"""
Puts things back the way they were before one event.

An update is undone field by field: only what that event changed goes back, so a later
change to another field survives. `started`, `arrived`, `completed` and `skipped` changed
no row. The `undone` event alone takes them back, because the engine ignores events that
have one.

To support a new kind of target, add a function to RESTORE.
"""

from django.utils import timezone

from blip.utils.exceptions import NotImplementedYetError
from blip.world.models import Mission, Place
from blip.world.resources.event.spec import EventVerb
from blip.world.resources.place.spec import PlaceUpdateSpec

ROW_VERBS = {EventVerb.created, EventVerb.updated, EventVerb.deleted}


def undo_changes(event, user):
    """Call it inside a transaction. The caller writes the `undone` event."""
    if event.verb not in ROW_VERBS:
        return
    kind = "place" if event.place_id else "mission"
    RESTORE[kind](event, user)


def clear_place_of_missions(place, user):
    """Takes a place away from its missions. Returns them, so undo can give it back."""
    missions = Mission.objects.filter(owner=place.owner, place=place)
    cleared = [
        {"id": str(mission.external_id), "place": str(place.external_id)}
        for mission in missions.select_for_update().order_by("id")
    ]
    missions.update(place=None, updated_by=user, modified_date=timezone.now())
    return cleared


def restore_place(event, user):
    # The place may be deleted now, so not `objects`.
    place = Place.all_objects.select_for_update().get(pk=event.place_id)
    place.updated_by = user
    if event.verb == EventVerb.created:
        clear_place_of_missions(place, user)
        place.delete()
    elif event.verb == EventVerb.updated:
        PlaceUpdateSpec.model_validate(
            changed_fields(event, "place", PlaceUpdateSpec)
        ).de_serialize(place)
        place.save()
    else:
        place.deleted = False
        place.save()
        ids = [mission["id"] for mission in event.before["missions"]]
        # A mission that got another place in the meantime keeps it.
        Mission.objects.filter(
            owner=event.owner, external_id__in=ids, place=None
        ).update(place=place, updated_by=user, modified_date=timezone.now())


def restore_mission(event, user):
    """Built with the mission routes (packet 1C). Until then no event can need it."""
    raise NotImplementedYetError


def changed_fields(event, kind, update_spec):
    """The old values of the fields that this event changed."""
    before, after = event.before[kind], event.result["body"]
    return {
        name: before[name]
        for name in update_spec.model_fields
        if before[name] != after[name]
    }


RESTORE = {"place": restore_place, "mission": restore_mission}
