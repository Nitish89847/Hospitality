from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from rest_framework import serializers, viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from datetime import timedelta
from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes

from .models import Insurer, PolicyPlan, Policy, Claim
from .permissions import HasRole, IsInsuranceProvider
from .serializers import InsurerSerializer, PolicySerializer, PreAuthSerializer, RegisterPolicySerializer
from django.db.models import Avg, DurationField, ExpressionWrapper, F, Sum
from .models import CarePackage, PreAuthorization
from django.core.exceptions import ValidationError
from hospitals.models import Hospital


import os
from hospitals.models import Hospital
from .models import ClaimDocument
from .serializers import PatientClaimSerializer


from .serializers import (
    InsurerSerializer, PatientClaimSerializer, PolicyApplicationSerializer,
    PolicySerializer, PreAuthSerializer, RegisterPolicySerializer,
)

import razorpay
from django.conf import settings


#patient API
class InsurerViewSet(viewsets.ReadOnlyModelViewSet):
    """
    GET  /api/insurance/insurers/                     -> insurers with all plans and features
    GET  /api/insurance/insurers/?scheme_type=PM-JAY  -> filtered by scheme
    GET  /api/insurance/insurers/<id>/                -> one insurer with its plans
    POST /api/insurance/insurers/<id>/enroll/         -> body: {"plan_id": 3}
    """
    serializer_class = InsurerSerializer
    permission_classes = [HasRole]

    # Add roles here to open an action up to more users
    role_access = {
        "list": ("patient",),
        "retrieve": ("patient",),
        "my_policies": ("patient",),
        "claims": ("patient",),
        "claim_hospitals": ("patient",),
        "claim_packages": ("patient",),
        "enroll_order": ("patient",),
        "enroll_verify": ("patient",),
        "reapply_claim": ("patient",),
    }

    def get_queryset(self):
        plans = PolicyPlan.objects.filter(is_active=True)
        scheme_type = self.request.query_params.get("scheme_type")
        if scheme_type:
            plans = plans.filter(scheme_type=scheme_type)

        qs = Insurer.objects.filter(is_active=True).prefetch_related(
            Prefetch("plans", queryset=plans)
        )
        if scheme_type:
            qs = qs.filter(plans__in=plans).distinct()
        return qs


    def _validate_enrollment_request(self, request, insurer):
        plan_id = request.data.get("plan_id")
        try:
            plan = PolicyPlan.objects.get(pk=plan_id, insurer=insurer, is_active=True)
        except (PolicyPlan.DoesNotExist, ValueError, TypeError):
            return None, None, None, Response(
                {"detail": "Plan not found for this insurer."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if Policy.objects.filter(
            owner=request.user, plan=plan, status__in=["pending", "active"]
        ).exists():
            return None, None, None, Response(
                {"detail": "You already have a pending or active policy for this plan."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payment_method = (request.data.get("payment_method") or "").strip().lower()
        if plan.annual_premium > 0 and payment_method not in ("upi", "card", "netbanking"):
            return None, None, None, Response(
                {"detail": "Choose a valid payment method: upi, card, or netbanking."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        app_data = request.data.get("application")
        if not isinstance(app_data, dict):
            return None, None, None, Response(
                {"detail": "Enrollment application details are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        app_serializer = PolicyApplicationSerializer(data=app_data)
        app_serializer.is_valid(raise_exception=True)
        return plan, payment_method, app_serializer, None

    @action(detail=True, methods=["post"], url_path="enroll-order")
    def enroll_order(self, request, pk=None):
        insurer = self.get_object()
        plan, _, _, err = self._validate_enrollment_request(request, insurer)
        if err:
            return err

        if plan.annual_premium <= 0:
            return Response({"requires_payment": False})

        client = razorpay.Client(
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
        )
        amount_paise = int(plan.annual_premium * 100)
        order = client.order.create({
            "amount": amount_paise,
            "currency": "INR",
            "payment_capture": 1,
            "notes": {
                "user_id": str(request.user.id),
                "plan_id": str(plan.id),
            },
        })
        return Response({
            "requires_payment": True,
            "order_id": order["id"],
            "amount": order["amount"],
            "currency": order["currency"],
            "razorpay_key_id": settings.RAZORPAY_KEY_ID,
        })

    @action(detail=True, methods=["post"], url_path="enroll-verify")
    def enroll_verify(self, request, pk=None):
        insurer = self.get_object()
        plan, payment_method, app_serializer, err = self._validate_enrollment_request(
            request, insurer
        )
        if err:
            return err

        order_id = str(request.data.get("razorpay_order_id", "")).strip()
        payment_id = str(request.data.get("razorpay_payment_id", "")).strip()
        signature = str(request.data.get("razorpay_signature", "")).strip()

        if plan.annual_premium > 0:
            if not (order_id and payment_id and signature):
                return Response(
                    {"detail": "Missing Razorpay payment confirmation fields."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
                return Response(
                    {"detail": "Razorpay keys are not configured on the server."},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR,
                )

            client = razorpay.Client(
                auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
            )
            try:
                client.utility.verify_payment_signature({
                    "razorpay_order_id": order_id,
                    "razorpay_payment_id": payment_id,
                    "razorpay_signature": signature,
                })
            except razorpay.errors.SignatureVerificationError:
                return Response(
                    {"detail": "Payment signature verification failed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            try:
                order = client.order.fetch(order_id)
            except razorpay.errors.BadRequestError as exc:
                return Response(
                    {"detail": f"Could not verify Razorpay order: {exc}"},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            expected_amount = int((plan.annual_premium * 100).to_integral_value())
            notes = order.get("notes") or {}
            if (
                order.get("amount") != expected_amount
                or order.get("currency") != "INR"
                or str(notes.get("user_id")) != str(request.user.id)
                or str(notes.get("plan_id")) != str(plan.id)
            ):
                return Response(
                    {"detail": "Payment order does not match this user or plan."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            order_id = ""
            payment_id = ""

        try:
            with transaction.atomic():
                if plan.annual_premium > 0 and (
                    Policy.objects.filter(razorpay_payment_id=payment_id).exists()
                    or Policy.objects.filter(razorpay_order_id=order_id).exists()
                ):
                    return Response(
                        {"detail": "This payment has already been used for another policy."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                policy = Policy.objects.create(
                    owner=request.user,
                    plan=plan,
                    premium=plan.annual_premium,
                    status="pending",
                    is_active=False,
                    payment_method=payment_method,
                    payment_status="paid" if plan.annual_premium > 0 else "unpaid",
                    razorpay_order_id=order_id,
                    razorpay_payment_id=payment_id,
                    paid_at=timezone.now() if plan.annual_premium > 0 else None,
                )
                app_serializer.save(policy=policy)
        except IntegrityError:
            return Response(
                {"detail": "You already have a pending or active policy for this plan."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(PolicySerializer(policy).data, status=status.HTTP_201_CREATED)



    @action(detail=False, methods=["get"], url_path="my-policies")
    def my_policies(self, request):
        # Always filtered by the logged-in user; no user id is accepted from the request
        policies = (
            Policy.objects.filter(owner=request.user)
            .select_related("plan__insurer", "application")
            .order_by("-created_at")
        )
        return Response(PolicySerializer(policies, many=True).data)





    @action(detail=False, methods=["get"], url_path="claim-hospitals")
    def claim_hospitals(self, request):
        names = set(
            Policy.objects.filter(
                owner=request.user, status="active", is_active=True
            ).values_list("plan__insurer__name", flat=True)
        )
        hospitals = Hospital.objects.filter(user__isnull=False).order_by("name")
        return Response([
            {
                "id": h.id,
                "name": h.name,
                "city": h.city,
                "in_network": any(n in (h.network_insurers or []) for n in names),
            }
            for h in hospitals
        ])


    @action(detail=False, methods=["get"], url_path="claim-packages")
    def claim_packages(self, request):
        hospital_id = request.query_params.get("hospital_id", "")

        if not hospital_id.isdigit():
            return Response(
                {"detail": "A valid hospital_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        packages = CarePackage.objects.filter(
            hospital_id=int(hospital_id),
            is_active=True,
        ).order_by("name")

        return Response([
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "price": float(p.price),
                "cashless_enabled": p.cashless_enabled,
            }
            for p in packages
        ])

    def _parse_claim_payload(self, request, require_files=True):
        def bad(msg):
            return None, Response({"detail": msg}, status=400)

        try:
            policy = Policy.objects.select_related("plan").get(
                pk=request.data.get("policy_id"),
                owner=request.user,
                status="active",
                is_active=True,
            )
        except (Policy.DoesNotExist, ValueError, TypeError):
            return bad("Choose one of your active policies.")

        if policy.waiting_period_ends_at and timezone.now() < policy.waiting_period_ends_at:
            ends_str = timezone.localtime(policy.waiting_period_ends_at).strftime("%d %b %Y")
            return bad(
                f"This policy is in its waiting period until {ends_str}. Claims cannot be filed before then."
            )

        try:
            hospital = Hospital.objects.get(pk=request.data.get("hospital_id"), user__isnull=False)
        except (Hospital.DoesNotExist, ValueError, TypeError):
            return bad("Choose a hospital that is registered on the platform.")

        package_id = request.data.get("package_id")
        if package_id:
            try:
                pkg = CarePackage.objects.get(pk=package_id, hospital=hospital, is_active=True)
            except (CarePackage.DoesNotExist, ValueError, TypeError):
                return bad("That package is not available at this hospital.")
            procedure = pkg.name
            amount_raw = pkg.price
        else:
            procedure = (request.data.get("procedure") or "").strip()
            amount_raw = request.data.get("estimated_amount")
            if not procedure:
                return bad("Procedure is required.")

        try:
            amount = Decimal(str(amount_raw))
        except Exception:
            return bad("Enter a valid estimated amount.")
        if not amount.is_finite() or amount <= 0:
            return bad("Estimated amount must be greater than 0.")
        if amount > policy.plan.sum_insured:
            return bad("Amount exceeds the sum insured of this policy.")

        files = request.FILES.getlist("documents")
        types = request.data.getlist("doc_types") if hasattr(request.data, "getlist") else []
        if require_files and not files:
            return bad("Upload at least one supporting document.")
        if len(files) > 10:
            return bad("You can upload at most 10 documents.")
        for f in files:
            if os.path.splitext(f.name)[1].lower() not in (".pdf", ".jpg", ".jpeg", ".png"):
                return bad(f"{f.name}: only PDF, JPG and PNG files are allowed.")
            if f.size > 5 * 1024 * 1024:
                return bad(f"{f.name}: files must be under 5 MB.")

        return {
            "policy": policy,
            "hospital": hospital,
            "procedure": procedure,
            "amount": amount,
            "description": (request.data.get("description") or "").strip(),
            "files": files,
            "types": types,
        }, None

    @action(detail=False, methods=["get", "post"], url_path="claims")
    def claims(self, request):
        if request.method == "GET":
            qs = (
                PreAuthorization.objects.filter(policy__owner=request.user)
                .select_related("hospital", "policy__plan__insurer")
                .prefetch_related("documents")
                .order_by("-requested_at")
            )
            return Response(
                PatientClaimSerializer(qs, many=True, context={"request": request}).data
            )

        parsed, err = self._parse_claim_payload(request, require_files=True)
        if err:
            return err

        valid = {c[0] for c in ClaimDocument.DOC_TYPES}
        with transaction.atomic():
            claim = PreAuthorization.objects.create(
                hospital=parsed["hospital"],
                policy=parsed["policy"],
                procedure=parsed["procedure"],
                estimated_amount=parsed["amount"],
                description=parsed["description"],
            )
            for i, f in enumerate(parsed["files"]):
                t = parsed["types"][i] if i < len(parsed["types"]) and parsed["types"][i] in valid else "other"
                ClaimDocument.objects.create(preauth=claim, doc_type=t, file=f)

        return Response(
            PatientClaimSerializer(claim, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=["post"], url_path=r"claims/(?P<claim_id>\d+)/reapply")
    def reapply_claim(self, request, claim_id=None):
        try:
            claim = PreAuthorization.objects.select_related("policy__plan", "hospital").prefetch_related("documents").get(
                pk=claim_id, policy__owner=request.user
            )
        except (PreAuthorization.DoesNotExist, ValueError, TypeError):
            return Response({"detail": "Claim not found."}, status=status.HTTP_404_NOT_FOUND)

        if claim.status != "rejected" and claim.insurer_status != "rejected":
            return Response(
                {"detail": "Only rejected claims can be reapplied."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        has_existing_docs = claim.documents.exists()
        parsed, err = self._parse_claim_payload(request, require_files=not has_existing_docs)
        if err:
            return err

        valid = {c[0] for c in ClaimDocument.DOC_TYPES}
        with transaction.atomic():
            claim.policy = parsed["policy"]
            claim.hospital = parsed["hospital"]
            claim.procedure = parsed["procedure"]
            claim.estimated_amount = parsed["amount"]
            claim.description = parsed["description"]
            claim.approved_amount = None
            claim.status = "pending"
            claim.hospital_note = ""
            claim.decided_at = None
            claim.insurer_status = "not_sent"
            claim.insurer_note = ""
            claim.insurer_decided_at = None
            claim.payment_status = "unpaid"
            claim.payment_reference = ""
            claim.paid_at = None
            claim.resubmitted = True
            claim.requested_at = timezone.now()
            claim.save()

            for i, f in enumerate(parsed["files"]):
                t = parsed["types"][i] if i < len(parsed["types"]) and parsed["types"][i] in valid else "other"
                ClaimDocument.objects.create(preauth=claim, doc_type=t, file=f)

        return Response(
            PatientClaimSerializer(claim, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )





# Insurance provider API


# period -> (days in the window, label for the comparison window)
PERIODS = {
    "week": (7, "previous 7 days"),
    "month": (30, "previous 30 days"),
    "year": (365, "previous 365 days"),
}
WRITTEN = ("active", "cancelled")  # pending and rejected policies are not "written"


def get_insurer(user):
    if user.role != "insurance_provider":
        return None
    insurer = getattr(user, "insurer_profile", None)
    if insurer:
        return insurer
    try:
        insurer, _ = Insurer.objects.get_or_create(user=user, defaults={"name": user.username})
    except IntegrityError:
        # an insurer with this name already exists
        insurer, _ = Insurer.objects.get_or_create(user=user, defaults={"name": f"{user.username} Insurance"})
    return insurer


def no_insurer():
    return Response(
        {"detail": "No insurer company is linked to this account. Ask an admin to link it."},
        status=status.HTTP_404_NOT_FOUND,
    )


def pct_change(current, previous):
    if not previous:
        return None  # nothing to compare against
    return round(float((current - previous) / previous * 100), 1)


def totals(insurer, start, end):
    """Premium, issued policies and loss ratio for the window (start, end]."""
    policies = Policy.objects.filter(
        plan__insurer=insurer, status__in=WRITTEN,
        created_at__gt=start, created_at__lte=end,
    )
    premium = policies.aggregate(t=Sum("premium"))["t"] or Decimal("0")
    issued = policies.filter(status="active").count()
    paid = Claim.objects.filter(
        policy__plan__insurer=insurer, status="paid",
        created_at__gt=start, created_at__lte=end,
    ).aggregate(t=Sum("amount"))["t"] or Decimal("0")
    loss_ratio = (paid / premium * 100) if premium else Decimal("0")
    return premium, issued, loss_ratio


@api_view(["GET"])
@permission_classes([IsInsuranceProvider])
def provider_stats(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    period = request.query_params.get("period", "month")
    if period not in PERIODS:
        return Response({"detail": "period must be week, month or year."}, status=400)

    days, label = PERIODS[period]
    now = timezone.now()
    cur_start = now - timedelta(days=days)
    prev_start = cur_start - timedelta(days=days)

    cur_premium, cur_issued, cur_lr = totals(insurer, cur_start, now)
    prev_premium, prev_issued, prev_lr = totals(insurer, prev_start, cur_start)
    pending = Policy.objects.filter(plan__insurer=insurer, status="pending").count()

    return Response({
        "insurer": insurer.name,
        "period": period,
        "compare_label": label,
        "gross_written_premium": {
            "value": float(cur_premium),
            "change": pct_change(cur_premium, prev_premium),
        },
        "active_policies": {
            "value": cur_issued,
            "change": pct_change(cur_issued, prev_issued),
        },
        "pending_underwriting": {"value": pending},  # live count
        "net_loss_ratio": {
            "value": round(float(cur_lr), 1),
            "change": round(float(cur_lr - prev_lr), 1) if prev_premium else None,
        },
    })

@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_name(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    name = str(request.data.get("name", "")).strip()
    if len(name) < 2 or len(name) > 255:
        return Response(
            {"detail": "Insurer name must be between 2 and 255 characters."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if Insurer.objects.filter(name__iexact=name).exclude(pk=insurer.pk).exists():
        return Response(
            {"detail": "An insurance provider with this name already exists."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        insurer.name = name
        insurer.save(update_fields=["name"])
    except IntegrityError:
        return Response(
            {"detail": "An insurance provider with this name already exists."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    return Response({"name": insurer.name})



class ProviderPlanSerializer(serializers.ModelSerializer):
    """A plan the insurance provider publishes for patients to enroll in."""
    sum_insured = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))
    annual_premium = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))
    co_pay_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, required=False,
        min_value=Decimal("0"), max_value=Decimal("100"),
    )
    room_eligibility = serializers.JSONField()
    covered_procedures = serializers.ListField(child=serializers.CharField(), required=False)
    exclusions = serializers.ListField(child=serializers.CharField(), required=False)

    class Meta:
        model = PolicyPlan
        fields = [
            "id", "name", "scheme_type", "sum_insured", "annual_premium",
            "co_pay_percent", "room_eligibility", "covered_procedures", "exclusions",
        ]

    def validate_name(self, value):
        if PolicyPlan.objects.filter(insurer=self.context["insurer"], name__iexact=value).exists():
            raise serializers.ValidationError("You already have a policy with this name.")
        return value

@api_view(["GET", "POST"])
@permission_classes([IsInsuranceProvider])
def provider_plans(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    if request.method == "POST":
        serializer = ProviderPlanSerializer(data=request.data, context={"insurer": insurer})
        serializer.is_valid(raise_exception=True)
        serializer.save(insurer=insurer)  # the company comes from the login, never from the request
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    plans = PolicyPlan.objects.filter(insurer=insurer, is_active=True).order_by("name")
    return Response(ProviderPlanSerializer(plans, many=True).data)

@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def register_policy(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    serializer = RegisterPolicySerializer(data=request.data, context={"insurer": insurer})
    serializer.is_valid(raise_exception=True)
    d = serializer.validated_data

    policy = Policy.objects.create(
        owner=d["patient"],
        plan=d["plan"],
        premium=d.get("premium", d["plan"].annual_premium),
        policy_number=d.get("policy_number", ""),
        status="active",
        is_active=True,
    )
    return Response(PolicySerializer(policy).data, status=status.HTTP_201_CREATED)



class CarePackageSerializer(serializers.ModelSerializer):
    class Meta:
        model = CarePackage
        fields = ["id", "name", "specialty", "description", "price", "stay_days", "room_class","inclusions", "is_active", "cashless_enabled", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_price(self, v):
        if v <= 0:
            raise serializers.ValidationError("Price must be greater than 0.")
        return v


def pct_change(cur, prev):
    if not prev:
        return None
    return round(float((cur - prev) / prev * 100), 1)


@api_view(["GET"])
@permission_classes([IsInsuranceProvider])
def provider_claims(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()
    qs = (
        PreAuthorization.objects.filter(policy__plan__insurer=insurer)
        .exclude(insurer_status="not_sent")
        .select_related("policy__owner", "policy__plan__insurer", "hospital")
        .prefetch_related("documents")
        .order_by("-requested_at")
    )
    view = request.query_params.get("view", "review")
    if view == "review":
        qs = qs.filter(insurer_status="pending")
    elif view == "payment":
        qs = qs.filter(insurer_status="approved").exclude(payment_status="paid")
    from .serializers import PreAuthSerializer
    return Response(PreAuthSerializer(qs[:50], many=True, context={"request": request}).data)


@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_claim_decide(request, pk):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()
    try:
        p = PreAuthorization.objects.select_related("policy__plan").get(pk=pk, policy__plan__insurer=insurer)
    except PreAuthorization.DoesNotExist:
        return Response({"detail": "Claim not found."}, status=404)
    if p.insurer_status != "pending":
        return Response({"detail": "This claim is not waiting for insurer review."}, status=400)

    decision = request.data.get("decision")
    if decision == "approve":
        try:
            amount = Decimal(str(request.data.get("approved_amount", p.approved_amount or p.estimated_amount)))
        except Exception:
            return Response({"detail": "Invalid approved_amount."}, status=400)
        if not amount.is_finite() or amount <= 0:
            return Response({"detail": "approved_amount must be greater than 0."}, status=400)
        if amount > p.policy.plan.sum_insured:
            return Response({"detail": "Amount exceeds the sum insured."}, status=400)
        p.approved_amount = amount
        p.insurer_status = "approved"
        p.payment_status = "processing"
    elif decision == "reject":
        p.insurer_status = "rejected"
        p.insurer_note = str(request.data.get("note", ""))[:255]
    else:
        return Response({"detail": "decision must be approve or reject."}, status=400)
    p.insurer_decided_at = timezone.now()
    p.save()
    return Response({"id": p.id, "insurer_status": p.insurer_status, "payment_status": p.payment_status})


@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_claim_pay(request, pk):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()
    try:
        p = PreAuthorization.objects.select_related("policy").get(pk=pk, policy__plan__insurer=insurer)
    except PreAuthorization.DoesNotExist:
        return Response({"detail": "Claim not found."}, status=404)
    if p.insurer_status != "approved" or p.payment_status != "processing":
        return Response({"detail": "This claim is not ready for payment."}, status=400)
    reference = str(request.data.get("reference", "")).strip()[:100]
    if not reference:
        return Response({"detail": "Enter the payment reference (for example the UTR number)."}, status=400)

    with transaction.atomic():
        p.payment_status = "paid"
        p.payment_reference = reference
        p.paid_at = timezone.now()
        p.save()
        Claim.objects.create(policy=p.policy, amount=p.approved_amount, status="paid")  # feeds the loss ratio
    return Response({"id": p.id, "payment_status": "paid"})


@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_claim_pay_order(request, pk):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    try:
        p = PreAuthorization.objects.select_related("policy", "hospital").get(
            pk=pk, policy__plan__insurer=insurer
        )
    except PreAuthorization.DoesNotExist:
        return Response({"detail": "Claim not found."}, status=404)

    if p.insurer_status != "approved" or p.payment_status != "processing":
        return Response({"detail": "This claim is not ready for payment."}, status=400)

    if not p.approved_amount or p.approved_amount <= 0:
        return Response({"detail": "Invalid approved amount."}, status=400)

    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        return Response(
            {"detail": "Razorpay keys are not configured on the server."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    client = razorpay.Client(
        auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
    )
    amount_paise = int((p.approved_amount * 100).to_integral_value())

    try:
        order = client.order.create({
            "amount": amount_paise,
            "currency": "INR",
            "payment_capture": 1,
            "notes": {
                "claim_id": str(p.id),
                "hospital_name": p.hospital.name[:100],
                "insurer_id": str(insurer.id),
            },
        })
    except razorpay.errors.BadRequestError as exc:
        return Response(
            {"detail": f"Razorpay error: {exc}"},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    # Save order id temporarily so pay-verify matches this exact claim (no migration needed)
    p.payment_reference = order["id"]
    p.save(update_fields=["payment_reference"])

    return Response({
        "order_id": order["id"],
        "amount": order["amount"],
        "currency": order["currency"],
        "razorpay_key_id": settings.RAZORPAY_KEY_ID,
    })


@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_claim_pay_verify(request, pk):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    order_id = str(request.data.get("razorpay_order_id", "")).strip()
    payment_id = str(request.data.get("razorpay_payment_id", "")).strip()
    signature = str(request.data.get("razorpay_signature", "")).strip()

    if not (order_id and payment_id and signature):
        return Response(
            {"detail": "Missing Razorpay payment confirmation fields."},
            status=400,
        )

    client = razorpay.Client(
        auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
    )
    try:
        client.utility.verify_payment_signature({
            "razorpay_order_id": order_id,
            "razorpay_payment_id": payment_id,
            "razorpay_signature": signature,
        })
    except razorpay.errors.SignatureVerificationError:
        return Response(
            {"detail": "Payment signature verification failed."},
            status=400,
        )

    with transaction.atomic():
        try:
            p = (
                PreAuthorization.objects.select_for_update()
                .select_related("policy")
                .get(pk=pk, policy__plan__insurer=insurer)
            )
        except PreAuthorization.DoesNotExist:
            return Response({"detail": "Claim not found."}, status=404)

        if p.insurer_status != "approved" or p.payment_status != "processing":
            return Response({"detail": "This claim is not ready for payment."}, status=400)

        if p.payment_reference and p.payment_reference != order_id:
            return Response(
                {"detail": "Order ID does not match this claim."},
                status=400,
            )

        p.payment_status = "paid"
        p.payment_reference = payment_id
        p.paid_at = timezone.now()
        p.save(update_fields=["payment_status", "payment_reference", "paid_at"])
        Claim.objects.create(policy=p.policy, amount=p.approved_amount, status="paid")

    return Response({
        "id": p.id,
        "payment_status": "paid",
        "payment_reference": payment_id,
    })

@api_view(["GET"])
@permission_classes([IsInsuranceProvider])
def provider_applications(request):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    qs = (
        Policy.objects.filter(plan__insurer=insurer)
        .select_related("owner", "plan__insurer", "application")
        .order_by("-created_at")
    )

    status_filter = request.query_params.get("status", "pending")
    if status_filter in ("pending", "active", "rejected"):
        qs = qs.filter(status=status_filter)
    elif status_filter != "all":
        return Response(
            {"detail": "status must be pending, active, rejected, or all."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    return Response(PolicySerializer(qs[:50], many=True).data)

@api_view(["POST"])
@permission_classes([IsInsuranceProvider])
def provider_application_decide(request, pk):
    insurer = get_insurer(request.user)
    if not insurer:
        return no_insurer()

    decision = request.data.get("decision")
    note = str(request.data.get("note", "")).strip()[:255]
    refund_id = ""

    with transaction.atomic():
        try:
            policy = (
                Policy.objects.select_for_update(of=("self",))
                .select_related("plan", "owner", "application")
                .get(pk=pk, plan__insurer=insurer)
            )
        except Policy.DoesNotExist:
            return Response({"detail": "Application not found."}, status=status.HTTP_404_NOT_FOUND)

        if policy.status != "pending":
            return Response(
                {"detail": "This application has already been reviewed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if decision == "approve":
            try:
                waiting_period_days = int(request.data.get("waiting_period_days", 0))
            except (TypeError, ValueError):
                return Response(
                    {"detail": "waiting_period_days must be a whole number."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if waiting_period_days < 0 or waiting_period_days > 3650:
                return Response(
                    {"detail": "waiting_period_days must be between 0 and 3650."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            now = timezone.now()
            policy.status = "active"
            policy.is_active = True
            policy.waiting_period_days = waiting_period_days
            policy.waiting_period_ends_at = (
                now + timedelta(days=waiting_period_days) if waiting_period_days > 0 else None
            )
            policy.approved_at = now
            policy.provider_note = note
            if not policy.policy_number:
                policy.policy_number = f"POL-{policy.id:06d}"
            policy.save()

        elif decision == "reject":
            if (
                policy.payment_status == "paid"
                and policy.razorpay_payment_id
                and policy.premium > 0
            ):
                if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
                    return Response(
                        {"detail": "Razorpay keys are not configured for refunds."},
                        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    )

                client = razorpay.Client(
                    auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
                )
                amount_paise = int((policy.premium * 100).to_integral_value())
                try:
                    refund = client.payment.refund(
                        policy.razorpay_payment_id,
                        {
                            "amount": amount_paise,
                            "notes": {
                                "policy_id": str(policy.id),
                                "reason": note or "Policy application rejected",
                            },
                        },
                    )
                    refund_id = refund.get("id", "")
                    policy.payment_status = "refunded"
                except razorpay.errors.BadRequestError as exc:
                    return Response(
                        {"detail": f"Could not process Razorpay refund: {exc}"},
                        status=status.HTTP_502_BAD_GATEWAY,
                    )

            policy.status = "rejected"
            policy.is_active = False
            policy.provider_note = note
            policy.save()

        else:
            return Response(
                {"detail": "decision must be approve or reject."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    data = PolicySerializer(policy).data
    if refund_id:
        data["refund_id"] = refund_id
    return Response(data)



class HospitalViewSet(viewsets.ViewSet):
    permission_classes = [HasRole]
    role_access = {"default": ("hospital",)}

    def _hospital(self, request):
        try:
            hospital, _ = Hospital.objects.get_or_create(
                user=request.user, defaults={"name": request.user.username}
            )
        except ValidationError:
            hospital = Hospital.objects.get(user=request.user)
        return hospital

    def _none(self):
        return Response(
            {"detail": "No hospital is linked to this account. Ask an admin to link it."},
            status=status.HTTP_404_NOT_FOUND,
        )

    def stats(self, request):
        h = self._hospital(request)
        if not h:
            return self._none()

        now = timezone.now()
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        prev_start = (month_start - timedelta(days=1)).replace(day=1)
        prev_end = prev_start + (now - month_start)  # same elapsed days last month

        pending = h.preauths.filter(status="pending")
        pending_sum = pending.aggregate(t=Sum("estimated_amount"))["t"] or Decimal("0")

        def approved_total(start, end):
            qs = h.preauths.filter(status="approved", decided_at__gte=start, decided_at__lt=end)
            return qs.aggregate(t=Sum("approved_amount"))["t"] or Decimal("0")

        mtd = approved_total(month_start, now)
        prev = approved_total(prev_start, prev_end)

        decided = h.preauths.filter(status__in=["approved", "rejected"], decided_at__gte=month_start)
        total_decided = decided.count()
        clean = decided.filter(status="approved", resubmitted=False).count()

        avg = h.preauths.exclude(decided_at=None).aggregate(
            a=Avg(ExpressionWrapper(F("decided_at") - F("requested_at"), output_field=DurationField()))
        )["a"]

        general_total = h.total_beds - h.icu_total
        general_occ = h.occupied_beds - h.icu_occupied
        pct = lambda a, b: round(a / b * 100, 1) if b else 0

        return Response({
            "name": h.name,
            "accreditations": h.accreditations,
            "is_verified": h.is_verified,
            "beds": {
                "total": h.total_beds, "occupied": h.occupied_beds,
                "percent": round(h.occupied_beds / h.total_beds * 100) if h.total_beds else 0,
                "icu_total": h.icu_total, "icu_occupied": h.icu_occupied,
                "icu_percent": pct(h.icu_occupied, h.icu_total),
                "general_total": general_total, "general_occupied": general_occ,
            },
            "pending_preauths": {
                "count": pending.count(), "estimated": float(pending_sum),
                "avg_turnaround_minutes": round(avg.total_seconds() / 60) if avg else None,
            },
            "approved_claims_mtd": {
                "value": float(mtd), "change": pct_change(mtd, prev),
                "clean_claim_rate": round(clean / total_decided * 100, 1) if total_decided else None,
            },
            "packages": {
                "active": h.packages.filter(is_active=True).count(),
                "cashless": h.packages.filter(is_active=True, cashless_enabled=True).count(),
                "networks": len(h.network_insurers or []),
            },
        })

    def preauths(self, request):
        h = self._hospital(request)
        if not h:
            return self._none()
        qs = (
            h.preauths
            .select_related("policy__owner", "policy__plan__insurer", "policy__application")
            .prefetch_related("documents")
            .order_by("-requested_at")
        )
        st = request.query_params.get("status")
        if st in ("pending", "approved", "rejected"):
            qs = qs.filter(status=st)
        return Response(PreAuthSerializer(qs[:50], many=True, context={"request": request}).data)

    def decide(self, request, pk=None):
        h = self._hospital(request)
        if not h:
            return self._none()
        try:
            p = h.preauths.get(pk=pk)
        except PreAuthorization.DoesNotExist:
            return Response({"detail": "Pre-authorization not found."}, status=404)
        if p.status != "pending":
            return Response({"detail": "This case has already been decided."}, status=400)

        decision = request.data.get("decision")
        if decision not in ("approve", "reject"):
            return Response({"detail": "decision must be approve or reject."}, status=400)

        if decision == "approve":
            try:
                amount = Decimal(str(request.data.get("approved_amount", p.estimated_amount)))
            except Exception:
                return Response({"detail": "Invalid approved_amount."}, status=400)
            if amount <= 0:
                return Response({"detail": "approved_amount must be greater than 0."}, status=400)
            p.approved_amount = amount
            p.status = "approved"
        else:
            p.status = "rejected"
        p.hospital_note = str(request.data.get("note", ""))[:255]
        if p.status == "approved":
            p.insurer_status = "pending"   # now goes to the insurance company
        p.decided_at = timezone.now()
        p.save()
        return Response({"id": p.id, "status": p.status})

    def packages(self, request):
        h = self._hospital(request)
        if not h:
            return self._none()
        if request.method == "POST":
            s = CarePackageSerializer(data=request.data)
            s.is_valid(raise_exception=True)
            s.save(hospital=h)
            return Response(s.data, status=status.HTTP_201_CREATED)
        return Response(CarePackageSerializer(h.packages.order_by("-created_at"), many=True).data)

    def toggle_package(self, request, pk=None):
        h = self._hospital(request)
        if not h:
            return self._none()
        try:
            pkg = h.packages.get(pk=pk)
        except CarePackage.DoesNotExist:
            return Response({"detail": "Package not found."}, status=404)
        field = request.data.get("field")
        if field not in ("is_active", "cashless_enabled"):
            return Response({"detail": "field must be is_active or cashless_enabled."}, status=400)
        setattr(pkg, field, not getattr(pkg, field))
        pkg.save(update_fields=[field])
        return Response(CarePackageSerializer(pkg).data)


    def update_beds(self, request):
        h = self._hospital(request)
        if not h:
            return self._none()
        try:
            total = int(request.data.get("total_beds", h.total_beds))
            icu_total = int(request.data.get("icu_total", h.icu_total))
            occ = int(request.data.get("occupied_beds", h.occupied_beds))
            icu = int(request.data.get("icu_occupied", h.icu_occupied))
        except (TypeError, ValueError):
            return Response({"detail": "Bed counts must be whole numbers."}, status=400)

        if min(total, icu_total, occ, icu) < 0:
            return Response({"detail": "Bed counts cannot be negative."}, status=400)
        if icu_total > total or occ > total or icu > icu_total or icu > occ or occ - icu > total - icu_total:
            return Response(
                {"detail": "Check the numbers: occupied beds cannot exceed the available ICU or general beds."},
                status=400,
            )

        data = {"total_beds": total, "icu_total": icu_total, "occupied_beds": occ, "icu_occupied": icu}
        Hospital.objects.filter(pk=h.pk).update(**data)
        return Response(data)

    def update_name(self, request):
        h = self._hospital(request)
        if not h:
            return self._none()

        name = str(request.data.get("name", "")).strip()
        if len(name) < 2 or len(name) > 255:
            return Response(
                {"detail": "Hospital name must be between 2 and 255 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        Hospital.objects.filter(pk=h.pk).update(name=name)
        return Response({"name": name})