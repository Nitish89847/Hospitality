from rest_framework.routers import DefaultRouter
from .views import InsurerViewSet
from django.urls import path



insurer_list = InsurerViewSet.as_view({"get": "list"})
insurer_detail = InsurerViewSet.as_view({"get": "retrieve"})
insurer_enroll = InsurerViewSet.as_view({"post": "enroll"})
my_policies = InsurerViewSet.as_view({"get": "my_policies"})

urlpatterns = [
    path("insurers/", insurer_list, name="insurer-list"),
    path("insurers/my-policies/", my_policies, name="my-policies"),
    path("insurers/<int:pk>/", insurer_detail, name="insurer-detail"),
    path("insurers/<int:pk>/enroll/", insurer_enroll, name="insurer-enroll"),
]