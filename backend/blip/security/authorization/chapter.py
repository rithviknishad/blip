from blip.security.authorization.base import (
    AuthorizationController,
    AuthorizationHandler,
)
from blip.world.models import Chapter


@AuthorizationController.register
class ChapterAccess(AuthorizationHandler):
    def get_chapters(self, user):
        return Chapter.objects.filter(owner=user)

    def can_create_chapter(self, user, obj=None):
        return user.is_active  # it will belong to them

    def can_read_chapter(self, user, obj):
        return self.is_owner(user, obj)

    def can_update_chapter(self, user, obj):
        return self.is_owner(user, obj)

    def can_delete_chapter(self, user, obj):
        return self.is_owner(user, obj)
