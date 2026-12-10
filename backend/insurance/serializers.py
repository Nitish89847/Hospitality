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
    plan_name = serializers.CharField(source="plan.name", read_only=True)

    class Meta:
        model = Policy
        fields = [
            "id", "insurer", "plan", "plan_name", "scheme_type", "sum_insured",
            "room_eligibility", "covered_procedures", "exclusions",
            "co_pay_percent", "created_at",
        ]