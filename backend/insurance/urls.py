from .views import InsurerViewSet, provider_claim_pay, provider_claim_pay_verify, provider_name, provider_plans, provider_stats, register_policy, provider_claim_pay_order
from django.urls import path
from .views import HospitalViewSet
from .views import provider_claims, provider_claim_decide
from .views import provider_application_decide,provider_applications



insurer_list = InsurerViewSet.as_view({"get": "list"})
insurer_detail = InsurerViewSet.as_view({"get": "retrieve"})
my_policies = InsurerViewSet.as_view({"get": "my_policies"})



h_stats = HospitalViewSet.as_view({"get": "stats"})
h_preauths = HospitalViewSet.as_view({"get": "preauths"})
h_decide = HospitalViewSet.as_view({"post": "decide"})
h_packages = HospitalViewSet.as_view({"get": "packages", "post": "packages"})
h_toggle = HospitalViewSet.as_view({"post": "toggle_package"})
h_beds = HospitalViewSet.as_view({"post": "update_beds"})

patient_claims = InsurerViewSet.as_view({"get": "claims", "post": "claims"})
claim_hospitals = InsurerViewSet.as_view({"get": "claim_hospitals"})

claim_packages = InsurerViewSet.as_view({"get": "claim_packages"})

insurer_enroll_order = InsurerViewSet.as_view({"post": "enroll_order"})
insurer_enroll_verify = InsurerViewSet.as_view({"post": "enroll_verify"})

reapply_claim = InsurerViewSet.as_view({"post": "reapply_claim"})

h_name = HospitalViewSet.as_view({"post": "update_name"})

urlpatterns = [
    path("insurers/", insurer_list, name="insurer-list"),
    path("insurers/my-policies/", my_policies, name="my-policies"),
    path("insurers/<int:pk>/", insurer_detail, name="insurer-detail"),

    path("provider/stats/", provider_stats, name="provider-stats"),
    path("provider/plans/", provider_plans, name="provider-plans"),
    path("provider/policies/", register_policy, name="provider-register-policy"),

    path("hospital/stats/", h_stats, name="hospital-stats"),
    path("hospital/preauths/", h_preauths, name="hospital-preauths"),
    path("hospital/preauths/<int:pk>/decide/", h_decide, name="hospital-decide"),
    path("hospital/packages/", h_packages, name="hospital-packages"),
    path("hospital/packages/<int:pk>/toggle/", h_toggle, name="hospital-toggle"),
    path("hospital/beds/", h_beds, name="hospital-beds"),

    path("insurers/claims/", patient_claims, name="patient-claims"),
    path("insurers/claim-hospitals/", claim_hospitals, name="claim-hospitals"),
    path("provider/claims/", provider_claims, name="provider-claims"),
    path("provider/claims/<int:pk>/decide/", provider_claim_decide, name="provider-claim-decide"),
    path("provider/claims/<int:pk>/pay/", provider_claim_pay, name="provider-claim-pay"),
    path("insurers/claim-packages/", claim_packages, name="claim-packages"),

    path("insurers/<int:pk>/enroll-order/", insurer_enroll_order, name="insurer-enroll-order"),
    path("insurers/<int:pk>/enroll-verify/", insurer_enroll_verify, name="insurer-enroll-verify"),

    path("provider/applications/", provider_applications, name="provider-applications"),
    path("provider/applications/<int:pk>/decide/", provider_application_decide, name="provider-application-decide"),

    path("insurers/claims/<int:claim_id>/reapply/", reapply_claim, name="claim-reapply"),

    path("provider/claims/<int:pk>/pay-order/", provider_claim_pay_order, name="provider-claim-pay-order"),
    path("provider/claims/<int:pk>/pay-verify/", provider_claim_pay_verify, name="provider-claim-pay-verify"),

    path("hospital/name/", h_name, name="hospital-name"),

    path("provider/name/", provider_name, name="provider-name"),
]