from django.db import models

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
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="active")
    premium = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "plan"], name="unique_owner_plan"
            )
        ]

    def __str__(self):
        return f"{self.owner.username} - {self.plan}"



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
    STATUS_CHOICES = [("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")]
    hospital = models.ForeignKey("hospitals.Hospital", on_delete=models.CASCADE, related_name="preauths")
    policy = models.ForeignKey(Policy, on_delete=models.CASCADE, related_name="preauths")
    procedure = models.CharField(max_length=255)
    estimated_amount = models.DecimalField(max_digits=12, decimal_places=2)
    approved_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    resubmitted = models.BooleanField(default=False)  # False = clean first-pass
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.procedure} ({self.status})"