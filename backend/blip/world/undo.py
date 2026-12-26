"""
Puts things back the way they were before one event.

An update is undone field by field: only what that event changed goes back, so a later
change to another field survives. `started`, `arrived`, `completed` and `skipped` changed
no row. The `undone` event alone takes them back, because the engine ignores events that
have one.

To support a new kind of target, add a function to RESTORE.
"""

from django.utils import timezone

from blip.security.agents import check_unseen_undo
from blip.utils.exceptions import CycleError
from blip.world.models import Mission, Place
from blip.world.resources.event.spec import EventVerb
from blip.world.resources.mission.spec import MissionUpdateSpec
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
        changed = changed_fields(event, "place", PlaceUpdateSpec)
        check_unseen_undo(user, event, place, changed)
        PlaceUpdateSpec.model_validate(changed).de_serialize(place)
        place.save()
    else:
        place.deleted = False
        place.save()
        ids = [mission["id"] for mission in event.before["missions"]]
        # A mission that got another place in the meantime keeps it.
        Mission.objects.filter(
            owner=event.owner, external_id__in=ids, place=None
        ).update(place=place, updated_by=user, modified_date=timezone.now())


def waits_for_itself(missions, own_id):
    """
    True if following `after` from `missions` reaches the mission `own_id`. One query for
    each level of links. Deleted missions do not count.
    """
    level, seen = list(missions), set()
    while level:
        if any(mission.external_id == own_id for mission in level):
            return True
        seen.update(mission.pk for mission in level)
        links = Mission.after.through.objects.filter(
            from_mission_id__in=[mission.pk for mission in level],
            to_mission__deleted=False,
        ).select_related("to_mission")
        level = list(
            {
                link.to_mission_id: link.to_mission
                for link in links
                if link.to_mission_id not in seen
            }.values()
        )
    return False


def set_after(mission, missions):
    """
    Replaces the links that `mission` waits for. `after.set` looks only at live missions,
    so it would keep a link to a deleted one, and that link would come back on restore.
    """
    through = Mission.after.through
    through.objects.filter(from_mission=mission).delete()
    through.objects.bulk_create(
        through(from_mission=mission, to_mission=other) for other in missions
    )


def restore_mission(event, user):
    # The row may be deleted now, so not `objects`.
    mission = Mission.all_objects.select_for_update().get(pk=event.mission_id)
    mission.updated_by = user
    if event.verb == EventVerb.created:
        mission.delete()
        return
    if event.verb == EventVerb.deleted:
        mission.deleted = False
        if mission.place_id and not Place.objects.filter(pk=mission.place_id).exists():
            mission.place = None
        mission.save()
    else:
        restore_mission_fields(event, mission, user)
    # The links may have changed since, so two missions could now wait for each other.
    if waits_for_itself(mission.after.all(), mission.external_id):
        raise CycleError


def restore_mission_fields(event, mission, user):
    """Puts back only what this update changed. Times for single days come last."""
    before, owner = event.before["mission"], mission.owner
    changed = changed_fields(event, "mission", MissionUpdateSpec)
    check_unseen_undo(user, event, mission, changed)
    fields = {
        name: value for name, value in changed.items() if name not in ("after", "place")
    }
    MissionUpdateSpec.model_validate(fields).de_serialize(mission)
    if "place" in changed:
        mission.place = (
            Place.objects.filter(owner=owner, external_id=before["place"]).first()
            if before["place"]
            else None
        )
    # Per date: a date that this event changed goes back to its old entry, or is removed.
    old = {entry["date"]: entry for entry in before["overrides"]}
    new = {entry["date"]: entry for entry in event.result["body"]["overrides"]}
    current = {entry["date"]: entry for entry in mission.overrides}
    for date in old.keys() | new.keys():
        if old.get(date) != new.get(date):
            if date in old:
                current[date] = old[date]
            else:
                current.pop(date, None)
    mission.overrides = sorted(current.values(), key=lambda entry: entry["date"])
    if mission.recurrence["type"] == "once":
        # Days for single days belong to a repeating mission only.
        mission.overrides = []
    # Undoing one field must not leave dates that do not fit together. The stored
    # values are checked with the same rules as an update.
    MissionUpdateSpec().check_dates(mission)
    mission.save()
    if "after" in changed:
        old_ids = before["after"]
        set_after(mission, Mission.objects.filter(owner=owner, external_id__in=old_ids))


def changed_fields(event, kind, update_spec):
    """The old values of the fields that this event changed."""
    before, after = event.before[kind], event.result["body"]
    return {
        name: before[name]
        for name in update_spec.model_fields
        if before[name] != after[name]
    }


RESTORE = {"place": restore_place, "mission": restore_mission}
