from rest_framework.routers import DefaultRouter
from .views import InsurerViewSet
from .views import provider_plans, provider_stats, register_policy
from django.urls import path



insurer_list = InsurerViewSet.as_view({"get": "list"})
insurer_detail = InsurerViewSet.as_view({"get": "retrieve"})
insurer_enroll = InsurerViewSet.as_view({"post": "enroll"})
my_policies = InsurerViewSet.as_view({"get": "my_policies"})

provider_stats = InsurerViewSet.as_view({"get": "provider_stats"})
provider_plans = InsurerViewSet.as_view({"get": "provider_plans"})
register_policy = InsurerViewSet.as_view({"post": "register_policy"})

urlpatterns = [
    path("insurers/", insurer_list, name="insurer-list"),
    path("insurers/my-policies/", my_policies, name="my-policies"),
    path("insurers/<int:pk>/", insurer_detail, name="insurer-detail"),
    path("insurers/<int:pk>/enroll/", insurer_enroll, name="insurer-enroll"),

    path("provider/stats/", provider_stats, name="provider-stats"),
    path("provider/plans/", provider_plans, name="provider-plans"),
    path("provider/policies/", register_policy, name="provider-register-policy"),
]