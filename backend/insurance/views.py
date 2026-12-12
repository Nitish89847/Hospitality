from django.db import transaction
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
from .serializers import InsurerSerializer, PolicySerializer, RegisterPolicySerializer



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
        "enroll": ("patient",),
        "my_policies": ("patient",),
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

    @action(detail=True, methods=["post"])
    def enroll(self, request, pk=None):
        insurer = self.get_object()
        plan_id = request.data.get("plan_id")

        try:
            plan = PolicyPlan.objects.get(
                pk=plan_id, insurer=insurer, is_active=True
            )
        except (PolicyPlan.DoesNotExist, ValueError, TypeError):
            return Response(
                {"detail": "Plan not found for this insurer."},
                status=status.HTTP_404_NOT_FOUND,
            )

        with transaction.atomic():
            if Policy.objects.filter(owner=request.user, plan=plan).exists():
                return Response(
                    {"detail": "You are already enrolled in this plan."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            policy = Policy.objects.create(owner=request.user, plan=plan, premium=plan.annual_premium)
        return Response(PolicySerializer(policy).data, status=status.HTTP_201_CREATED)



    @action(detail=False, methods=["get"], url_path="my-policies")
    def my_policies(self, request):
        # Always filtered by the logged-in user; no user id is accepted from the request
        policies = (
            Policy.objects.filter(owner=request.user)
            .select_related("plan__insurer")
            .order_by("-created_at")
        )
        return Response(PolicySerializer(policies, many=True).data)




# Insurance provider API


# period -> (days in the window, label for the comparison window)
PERIODS = {
    "week": (7, "previous 7 days"),
    "month": (30, "previous 30 days"),
    "year": (365, "previous 365 days"),
}
WRITTEN = ("active", "cancelled")  # pending and rejected policies are not "written"


def get_insurer(user):
    return getattr(user, "insurer_profile", None)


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
    )
    return Response(PolicySerializer(policy).data, status=status.HTTP_201_CREATED)