from django.db import models
from django.db.models import Q

# Create your models here.

SCHEME_CHOICES = [
    ("private", "Private"),
    ("ESI", "ESI"),
    ("PM-JAY", "PM-JAY"),
    ("state_scheme", "State Scheme"),
]


class Insurer(models.Model):
    INSURER_TYPE_CHOICES = [
        ("private", "Private Insurer"),
        ("government", "Government Scheme"),
    ]
    # Must match the strings used in Hospital.network_insurers exactly
    name = models.CharField(max_length=255, unique=True)
    insurer_type = models.CharField(max_length=20, choices=INSURER_TYPE_CHOICES, default="private")
    is_active = models.BooleanField(default=True)

    user = models.OneToOneField(
        "users.User",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="insurer_profile",
        limit_choices_to={"role": "insurance_provider"},
    )

    def __str__(self):
        return self.name


class PolicyPlan(models.Model):
    insurer = models.ForeignKey(Insurer, related_name="plans", on_delete=models.CASCADE)
    name = models.CharField(max_length=255)
    scheme_type = models.CharField(max_length=20, choices=SCHEME_CHOICES)
    sum_insured = models.DecimalField(max_digits=12, decimal_places=2)
    annual_premium = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    room_eligibility = models.JSONField()
    # {"category": "semi_private", "cap_per_day": 3000, "icu_covered": true, "icu_cap_per_day": 8000}
    covered_procedures = models.JSONField(default=list)
    exclusions = models.JSONField(default=list)
    co_pay_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ("insurer", "name")

    def __str__(self):
        return f"{self.insurer.name} - {self.name}"

class Policy(models.Model):


    STATUS_CHOICES = [
        ("pending", "Pending Underwriting"),
        ("active", "Active"),
        ("rejected", "Rejected"),
        ("cancelled", "Cancelled"),
    ]

    status = models.CharField(
    max_length=20,
    choices=STATUS_CHOICES,
    default="pending",
    )

    is_active = models.BooleanField(default=False)


    """A patient's enrollment in a plan. Terms are read from `plan`."""
    owner = models.ForeignKey(
        "users.User",
        on_delete=models.CASCADE,
        related_name="policies",
        limit_choices_to={"role": "patient"},
    )
    plan = models.ForeignKey(
        PolicyPlan,
        on_delete=models.PROTECT,
        related_name="enrollments",
    )
    policy_number = models.CharField(max_length=50, blank=True)
    premium = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    # Payment fields
    payment_method = models.CharField(max_length=20, blank=True)  # upi, card, netbanking
    payment_status = models.CharField(
        max_length=20,
        choices=[("unpaid", "Unpaid"), ("paid", "Paid"), ("refunded", "Refunded")],
        default="unpaid",
    )
    razorpay_order_id = models.CharField(max_length=100, blank=True)
    razorpay_payment_id = models.CharField(max_length=100, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    # Underwriting & waiting period fields
    waiting_period_days = models.PositiveIntegerField(default=0)
    waiting_period_ends_at = models.DateTimeField(null=True, blank=True)
    provider_note = models.CharField(max_length=255, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "plan"],
                condition=Q(status__in=["pending", "active"]),
                name="unique_active_or_pending_owner_plan",
            )
        ]

    def __str__(self):
        return f"{self.owner.username} - {self.plan}"


class PolicyApplication(models.Model):
    GENDER_CHOICES = [
        ("male", "Male"),
        ("female", "Female"),
        ("other", "Other"),
    ]

    policy = models.OneToOneField(
        Policy, on_delete=models.CASCADE, related_name="application"
    )
    # Personal information
    full_name = models.CharField(max_length=255)
    date_of_birth = models.DateField()
    gender = models.CharField(max_length=20, choices=GENDER_CHOICES)
    mobile_number = models.CharField(max_length=20)
    email = models.EmailField()
    residential_address = models.TextField()

    # Pre-existing Diseases / Medical History
    has_preexisting_disease = models.BooleanField(default=False)
    preexisting_conditions = models.JSONField(default=list, blank=True)
    approximate_diagnosis_date = models.DateField(null=True, blank=True)
    currently_on_medication = models.BooleanField(default=False)
    medication_details = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Application for {self.full_name} ({self.policy_id})"



class Claim(models.Model):
    """A claim made against a policy. Paid claims feed the loss ratio."""
    STATUS_CHOICES = [
        ("submitted", "Submitted"),
        ("paid", "Paid"),
        ("rejected", "Rejected"),
    ]
    policy = models.ForeignKey(Policy, on_delete=models.CASCADE, related_name="claims")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="submitted")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Claim {self.id} ({self.status})"



class CarePackage(models.Model):
    hospital = models.ForeignKey("hospitals.Hospital", on_delete=models.CASCADE, related_name="packages")
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    is_active = models.BooleanField(default=True)
    cashless_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    specialty = models.CharField(max_length=100, blank=True)
    stay_days = models.PositiveIntegerField(null=True, blank=True)
    room_class = models.CharField(max_length=50, blank=True)
    inclusions = models.TextField(blank=True)

    def __str__(self):
        return f"{self.hospital.name} - {self.name}"


class PreAuthorization(models.Model):
    STATUS_CHOICES = [("not_sent", "Not sent"), ("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")]
    PAYMENT_CHOICES = [("unpaid", "Unpaid"),("processing", "Processing"),("paid", "Paid"),]

    hospital = models.ForeignKey("hospitals.Hospital", on_delete=models.CASCADE, related_name="preauths")
    policy = models.ForeignKey(Policy, on_delete=models.CASCADE, related_name="preauths")
    procedure = models.CharField(max_length=255)
    estimated_amount = models.DecimalField(max_digits=12, decimal_places=2)
    approved_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    resubmitted = models.BooleanField(default=False)  # False = clean first-pass
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    description = models.TextField(blank=True)
    hospital_note = models.CharField(max_length=255, blank=True)
    insurer_status = models.CharField(max_length=20,choices=STATUS_CHOICES,default="not_sent")
    insurer_note = models.CharField(max_length=255, blank=True)
    insurer_decided_at = models.DateTimeField(null=True,blank=True,)
    payment_status = models.CharField(max_length=20,choices=PAYMENT_CHOICES,default="unpaid",)
    payment_reference = models.CharField(max_length=100,blank=True,)
    paid_at = models.DateTimeField(null=True,blank=True,)


class ClaimDocument(models.Model):
    DOC_TYPES = [
        ("bill", "Hospital bill"), ("discharge", "Discharge summary"),
        ("reports", "Prescription / reports"), ("id", "ID proof"), ("other", "Other"),
    ]
    preauth = models.ForeignKey(PreAuthorization, on_delete=models.CASCADE, related_name="documents")
    doc_type = models.CharField(max_length=20, choices=DOC_TYPES, default="other")
    file = models.FileField(upload_to="claims/%Y/%m/")
    uploaded_at = models.DateTimeField(auto_now_add=True)