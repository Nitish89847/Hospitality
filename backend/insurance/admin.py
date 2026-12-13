from django.contrib import admin
from .models import CarePackage, Claim, Insurer, Policy, PolicyPlan, PreAuthorization

# Register your models here.

admin.site.register(Policy)
admin.site.register(Insurer)
admin.site.register(PolicyPlan)

admin.site.register(Claim)
admin.site.register(CarePackage)
admin.site.register(PreAuthorization)
