from django.urls import include, path

from config.auth_views import LoginView, LogoutView, TokenRefreshView

urlpatterns = [
    path("api/v1/auth/login/", LoginView.as_view(), name="auth-login"),
    path("api/v1/auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("api/v1/auth/token/refresh/", TokenRefreshView.as_view(), name="auth-refresh"),
    path("api/v1/", include("config.api_router")),
]

# Errors outside the API views, such as an unknown address, keep the same shape.
handler400 = "config.exception_handler.bad_request"
handler403 = "config.exception_handler.permission_denied"
handler404 = "config.exception_handler.page_not_found"
handler500 = "config.exception_handler.server_error"
