from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models

# Create your models here.

class User(AbstractUser):
    ROLE_CHOICES = [
        ("patient", "Patient"),
        ("insurance_provider", "Insurance Provider"),
        ("hospital", "Hospital"),
    ]
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default="patient")
    phone_number = models.CharField(max_length=15, blank=True)
    
    enrolled_providers = models.ManyToManyField(
        "self",
        through="Enrollment",
        through_fields=("patient", "insurance_provider"),
        symmetrical=False,
        related_name="enrolled_patients",
        blank=True,
    )

    # Insurance provider -> hospitals the provider covers
    hospitals = models.ManyToManyField(
        "self",
        through="Coverage",
        through_fields=("insurance_provider", "hospital"),
        symmetrical=False,
        related_name="covering_providers",
        blank=True,
    )

    def __str__(self):
        return f"{self.username} ({self.role})"


class Enrollment(models.Model):
    """A patient's enrollment with an insurance provider."""

    patient = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="enrollments",
        limit_choices_to={"role": "patient"},
    )
    insurance_provider = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="patient_enrollments",
        limit_choices_to={"role": "insurance_provider"},
    )
    policy_number = models.CharField(max_length=50, blank=True)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["patient", "insurance_provider"],
                name="unique_patient_provider_enrollment",
            )
        ]

    def clean(self):
        super().clean()
        if self.patient_id and self.patient.role != "patient":
            raise ValidationError({"patient": "This user is not a patient."})
        if self.insurance_provider_id and self.insurance_provider.role != "insurance_provider":
            raise ValidationError({"insurance_provider": "This user is not an insurance provider."})

    def __str__(self):
        return f"{self.patient.username} -> {self.insurance_provider.username}"


class Coverage(models.Model):
    """A hospital covered by (in the network of) an insurance provider."""

    insurance_provider = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="coverages",
        limit_choices_to={"role": "insurance_provider"},
    )
    hospital = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="hospital_coverages",
        limit_choices_to={"role": "hospital"},
    )
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["insurance_provider", "hospital"],
                name="unique_provider_hospital_coverage",
            )
        ]

    def clean(self):
        super().clean()
        if self.insurance_provider_id and self.insurance_provider.role != "insurance_provider":
            raise ValidationError({"insurance_provider": "This user is not an insurance provider."})
        if self.hospital_id and self.hospital.role != "hospital":
            raise ValidationError({"hospital": "This user is not a hospital."})

    def __str__(self):
        return f"{self.insurance_provider.username} covers {self.hospital.username}"