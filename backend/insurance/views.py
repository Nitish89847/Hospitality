from django.db import transaction
from django.db.models import Prefetch
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Insurer, PolicyPlan, Policy
from .permissions import HasRole
from .serializers import InsurerSerializer, PolicySerializer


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
            policy = Policy.objects.create(owner=request.user, plan=plan)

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