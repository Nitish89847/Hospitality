from rest_framework import serializers
from .models import ClaimDocument, Insurer, PolicyPlan, Policy, CarePackage, PreAuthorization
from django.contrib.auth import get_user_model
User = get_user_model()


class PolicyPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = PolicyPlan
        fields = [
            "id", "name", "scheme_type", "sum_insured", "annual_premium", "room_eligibility",
            "covered_procedures", "exclusions", "co_pay_percent",
        ]


class InsurerSerializer(serializers.ModelSerializer):
    plans = PolicyPlanSerializer(many=True, read_only=True)

    class Meta:
        model = Insurer
        fields = ["id", "name", "insurer_type", "plans"]




from django.utils import timezone
from .models import PolicyApplication

ALLOWED_CONDITIONS = {
    "Diabetes",
    "High blood pressure",
    "Heart disease",
    "Asthma or respiratory disease",
    "Thyroid disorder",
    "Kidney disease",
    "Cancer",
    "Other",
}

class PolicyApplicationSerializer(serializers.ModelSerializer):
    class Meta:
        model = PolicyApplication
        fields = [
            "full_name", "date_of_birth", "gender", "mobile_number",
            "email", "residential_address",
            "has_preexisting_disease", "preexisting_conditions",
            "approximate_diagnosis_date",
            "currently_on_medication", "medication_details",
        ]

    def validate(self, attrs):
        if attrs.get("has_preexisting_disease"):
            conditions = attrs.get("preexisting_conditions") or []
            if not conditions:
                raise serializers.ValidationError(
                    {"preexisting_conditions": "Select at least one applicable condition."}
                )
            invalid = [c for c in conditions if c not in ALLOWED_CONDITIONS]
            if invalid:
                raise serializers.ValidationError(
                    {"preexisting_conditions": f"Invalid conditions: {', '.join(invalid)}"}
                )
        else:
            attrs["preexisting_conditions"] = []
            attrs["approximate_diagnosis_date"] = None

        if not attrs.get("currently_on_medication"):
            attrs["medication_details"] = ""
        return attrs


class PolicySerializer(serializers.ModelSerializer):
    owner_username = serializers.CharField(source="owner.username", read_only=True)
    insurer_id = serializers.IntegerField(source="plan.insurer_id", read_only=True)
    insurer_name = serializers.CharField(source="plan.insurer.name", read_only=True)
    plan = PolicyPlanSerializer(read_only=True)
    application = PolicyApplicationSerializer(read_only=True)
    can_claim = serializers.SerializerMethodField()

    class Meta:
        model = Policy
        fields = [
            "id", "owner_username", "policy_number", "insurer_id", "insurer_name", "plan",
            "status", "is_active", "premium", "payment_method", "payment_status",
            "razorpay_payment_id", "waiting_period_days", "waiting_period_ends_at",
            "provider_note", "approved_at", "can_claim", "application", "created_at",
        ]
        read_only_fields = fields

    def get_can_claim(self, obj):
        if obj.status != "active" or not obj.is_active:
            return False
        if obj.waiting_period_ends_at and timezone.now() < obj.waiting_period_ends_at:
            return False
        return True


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
        if Policy.objects.filter(owner=patient, plan=plan, status__in=["pending", "active"]).exists():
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
    patient_name = serializers.SerializerMethodField()
    plan = serializers.IntegerField(source="policy.plan_id", read_only=True)
    plan_name = serializers.CharField(source="policy.plan.name", read_only=True)
    insurer = serializers.IntegerField(source="policy.plan.insurer_id", read_only=True)
    insurer_name = serializers.CharField(source="policy.plan.insurer.name", read_only=True)

    documents = ClaimDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = PreAuthorization
        fields = [
            "id", "patient", "patient_name", "insurer", "insurer_name", "plan", "plan_name",
            "procedure", "description", "hospital_name",
            "estimated_amount", "approved_amount", "status", "insurer_status",
            "payment_status", "payment_reference", "requested_at", "documents", "resubmitted",
        ]

    def get_patient_name(self, obj):
        app = getattr(obj.policy, "application", None)
        return app.full_name if app and app.full_name else obj.policy.owner.username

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
    policy_id = serializers.IntegerField(read_only=True)
    hospital_id = serializers.IntegerField(read_only=True)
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
            "id", "policy_id", "hospital_id", "hospital_name", "insurer_name", "plan_name",
            "procedure", "description", "estimated_amount", "approved_amount", "stage",
            "resubmitted", "hospital_note", "insurer_note", "payment_status",
            "payment_reference", "requested_at", "documents",
        ]
        read_only_fields = fields

    def get_stage(self, obj):
        return claim_stage(obj)