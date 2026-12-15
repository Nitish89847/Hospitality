from rest_framework import serializers
from .models import ClaimDocument, Insurer, PolicyPlan, Policy, CarePackage, PreAuthorization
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




class ClaimDocumentSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = ClaimDocument
        fields = ["id", "doc_type", "url", "uploaded_at"]

    def get_url(self, obj):
        request = self.context.get("request")
        return request.build_absolute_uri(obj.file.url) if request else obj.file.url


class PreAuthSerializer(serializers.ModelSerializer):
    hospital_name = serializers.CharField(source="hospital.name", read_only=True)

    # Not model fields on PreAuthorization, so resolved through policy
    patient = serializers.IntegerField(source="policy.owner_id", read_only=True)
    plan = serializers.IntegerField(source="policy.plan_id", read_only=True)
    insurer = serializers.IntegerField(source="policy.plan.insurer_id", read_only=True)

    documents = ClaimDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = PreAuthorization
        fields = [
            "id", "patient", "insurer", "plan", "procedure", "description", "hospital_name",
            "estimated_amount", "approved_amount", "status", "insurer_status",
            "payment_status", "payment_reference", "requested_at", "documents",
        ]

def claim_stage(p):
    if p.status == "rejected":
        return "rejected_hospital"
    if p.status == "pending":
        return "with_hospital"
    if p.insurer_status == "rejected":
        return "rejected_insurer"
    if p.insurer_status == "approved":
        return "paid" if p.payment_status == "paid" else "payment_processing"
    return "with_insurer"


class PatientClaimSerializer(serializers.ModelSerializer):
    hospital_name = serializers.CharField(source="hospital.name", read_only=True)
    insurer_name = serializers.CharField(source="policy.plan.insurer.name", read_only=True)
    plan_name = serializers.CharField(source="policy.plan.name", read_only=True)
    estimated_amount = serializers.DecimalField(max_digits=12, decimal_places=2, coerce_to_string=False, read_only=True)
    approved_amount = serializers.DecimalField(max_digits=12, decimal_places=2, coerce_to_string=False, read_only=True)
    stage = serializers.SerializerMethodField()
    documents = ClaimDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = PreAuthorization
        fields = [
            "id", "hospital_name", "insurer_name", "plan_name", "procedure", "description",
            "estimated_amount", "approved_amount", "stage", "hospital_note", "insurer_note",
            "payment_status", "payment_reference", "requested_at", "documents",
        ]
        read_only_fields = fields

    def get_stage(self, obj):
        return claim_stage(obj)