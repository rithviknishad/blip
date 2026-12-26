from django.test import SimpleTestCase

from blip.security.authorization import AuthorizationController, AuthorizationHandler


class AuthorizationControllerTest(SimpleTestCase):
    def test_unknown_names_are_errors(self):
        with self.assertRaisesMessage(ValueError, "can_fly"):
            AuthorizationController.call("can_fly", None)

    def test_two_handlers_cannot_share_a_name(self):
        class Duplicate(AuthorizationHandler):
            def can_update_place(self, user, obj):
                return True

        with self.assertRaisesMessage(ValueError, "can_update_place"):
            AuthorizationController.register(Duplicate)
