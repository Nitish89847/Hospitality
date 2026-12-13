from .views import InsurerViewSet, provider_plans, provider_stats, register_policy
from django.urls import path
from .views import HospitalViewSet



insurer_list = InsurerViewSet.as_view({"get": "list"})
insurer_detail = InsurerViewSet.as_view({"get": "retrieve"})
insurer_enroll = InsurerViewSet.as_view({"post": "enroll"})
my_policies = InsurerViewSet.as_view({"get": "my_policies"})



h_stats = HospitalViewSet.as_view({"get": "stats"})
h_preauths = HospitalViewSet.as_view({"get": "preauths"})
h_decide = HospitalViewSet.as_view({"post": "decide"})
h_packages = HospitalViewSet.as_view({"get": "packages", "post": "packages"})
h_toggle = HospitalViewSet.as_view({"post": "toggle_package"})
h_beds = HospitalViewSet.as_view({"post": "update_beds"})

urlpatterns = [
    path("insurers/", insurer_list, name="insurer-list"),
    path("insurers/my-policies/", my_policies, name="my-policies"),
    path("insurers/<int:pk>/", insurer_detail, name="insurer-detail"),
    path("insurers/<int:pk>/enroll/", insurer_enroll, name="insurer-enroll"),

    path("provider/stats/", provider_stats, name="provider-stats"),
    path("provider/plans/", provider_plans, name="provider-plans"),
    path("provider/policies/", register_policy, name="provider-register-policy"),

    path("hospital/stats/", h_stats, name="hospital-stats"),
    path("hospital/preauths/", h_preauths, name="hospital-preauths"),
    path("hospital/preauths/<int:pk>/decide/", h_decide, name="hospital-decide"),
    path("hospital/packages/", h_packages, name="hospital-packages"),
    path("hospital/packages/<int:pk>/toggle/", h_toggle, name="hospital-toggle"),
    path("hospital/beds/", h_beds, name="hospital-beds"),
]