from rest_framework import serializers
from .models import Insurer, PolicyPlan, Policy


class PolicyPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = PolicyPlan
        fields = [
            "id", "name", "scheme_type", "sum_insured", "room_eligibility",
            "covered_procedures", "exclusions", "co_pay_percent",
        ]


class InsurerSerializer(serializers.ModelSerializer):
    plans = PolicyPlanSerializer(many=True, read_only=True)

    class Meta:
        model = Insurer
        fields = ["id", "name", "insurer_type", "plans"]


class PolicySerializer(serializers.ModelSerializer):
    insurer_id = serializers.IntegerField(source="plan.insurer_id", read_only=True)
    insurer_name = serializers.CharField(source="plan.insurer.name", read_only=True)
    plan = PolicyPlanSerializer(read_only=True)

    class Meta:
        model = Policy
        fields = [
            "id", "policy_number", "insurer_id", "insurer_name",
            "plan", "is_active", "created_at",
        ]
        read_only_fields = fields