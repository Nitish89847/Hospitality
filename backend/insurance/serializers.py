from rest_framework import serializers
from .models import Insurer, PolicyPlan, Policy, CarePackage, PreAuthorization
from django.contrib.auth import get_user_model
User = get_user_model()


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


class RegisterPolicySerializer(serializers.Serializer):
    patient_username = serializers.CharField()
    plan_id = serializers.IntegerField()
    premium = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, min_value=0)
    policy_number = serializers.CharField(required=False, allow_blank=True, max_length=50)

    def validate(self, attrs):
        insurer = self.context["insurer"]
        try:
            patient = User.objects.get(username=attrs["patient_username"].strip(), role="patient")
        except User.DoesNotExist:
            raise serializers.ValidationError({"patient_username": "No patient with this username."})
        try:
            plan = PolicyPlan.objects.get(pk=attrs["plan_id"], insurer=insurer, is_active=True)
        except PolicyPlan.DoesNotExist:
            raise serializers.ValidationError({"plan_id": "Plan not found for your company."})
        if Policy.objects.filter(owner=patient, plan=plan).exists():
            raise serializers.ValidationError({"patient_username": "This patient already holds this plan."})
        attrs["patient"] = patient
        attrs["plan"] = plan
        return attrs