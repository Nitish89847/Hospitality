from rest_framework.routers import DefaultRouter
from .views import InsurerViewSet

router = DefaultRouter()
router.register("insurers", InsurerViewSet, basename="insurer")

urlpatterns = router.urls