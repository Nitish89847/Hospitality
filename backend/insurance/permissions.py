from rest_framework.permissions import BasePermission


class HasRole(BasePermission):
    """
    Reads the view's `role_access` dict: {action_name: (allowed roles)}.
    Falls back to the "default" entry, and denies if neither exists.
    """
    message = "Your role does not have access to this resource."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        access = getattr(view, "role_access", {})
        allowed = access.get(view.action, access.get("default", ()))
        return user.role in allowed


class IsInsuranceProvider(BasePermission):
    message = "Only insurance providers can access this resource."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.role == "insurance_provider")