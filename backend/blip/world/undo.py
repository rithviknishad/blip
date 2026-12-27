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
from blip.world.models import Chapter, Mission, Place
from blip.world.resources.chapter.spec import ChapterUpdateSpec
from blip.world.resources.checklist import checklist_before
from blip.world.resources.event.spec import EventVerb
from blip.world.resources.mission.spec import MissionUpdateSpec
from blip.world.resources.place.spec import PlaceUpdateSpec

ROW_VERBS = {EventVerb.created, EventVerb.updated, EventVerb.deleted}


def undo_changes(event, user):
    """Call it inside a transaction. The caller writes the `undone` event."""
    if event.verb not in ROW_VERBS:
        return
    kind = next(name for name in RESTORE if getattr(event, f"{name}_id"))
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


def clear_chapter_of_missions(chapter, user):
    """The same for a chapter."""
    missions = Mission.objects.filter(owner=chapter.owner, chapter=chapter)
    cleared = [
        {"id": str(mission.external_id)}
        for mission in missions.select_for_update().order_by("id")
    ]
    missions.update(chapter=None, updated_by=user, modified_date=timezone.now())
    return cleared


def restore_chapter(event, user):
    # The chapter may be deleted now, so not `objects`.
    chapter = Chapter.all_objects.select_for_update().get(pk=event.chapter_id)
    chapter.updated_by = user
    if event.verb == EventVerb.created:
        clear_chapter_of_missions(chapter, user)
        chapter.delete()
    elif event.verb == EventVerb.deleted:
        chapter.deleted = False
        chapter.save()
        ids = [mission["id"] for mission in event.before["missions"]]
        # A mission that is in another chapter by now stays there.
        Mission.objects.filter(
            owner=event.owner, external_id__in=ids, chapter=None
        ).update(chapter=chapter, updated_by=user, modified_date=timezone.now())
    elif "moved" in event.before:
        restore_chapter_fields(event, chapter, event.result["body"]["chapter"])
        restore_moved(event, user)
    else:
        restore_chapter_fields(event, chapter, event.result["body"])


def restore_chapter_fields(event, chapter, after):
    before = event.before["chapter"]
    changed = changed_fields(before, after, ChapterUpdateSpec)
    changed.pop("checklist", None)
    spec = ChapterUpdateSpec.model_validate(changed)
    spec.de_serialize(chapter)
    chapter.checklist = checklist_before(
        before["checklist"], after["checklist"], chapter.checklist
    )
    # Undoing one field must not leave dates that do not fit together.
    ChapterUpdateSpec().check_dates(chapter)
    chapter.save()


def restore_moved(event, user):
    """
    The missions that moved along with their chapter. One that is deleted stays so, and one
    that has left the chapter since keeps its days.
    """
    after = {mission["id"]: mission for mission in event.result["body"]["missions"]}
    before = {mission["id"]: mission for mission in event.before["moved"]}
    missions = Mission.objects.select_for_update().filter(
        owner=event.owner, chapter=event.chapter_id, external_id__in=before
    )
    for mission in missions.order_by("id"):
        name = str(mission.external_id)
        mission.updated_by = user
        restore_mission_fields(event, mission, before[name], after[name], user)


def restore_place(event, user):
    # The place may be deleted now, so not `objects`.
    place = Place.all_objects.select_for_update().get(pk=event.place_id)
    place.updated_by = user
    if event.verb == EventVerb.created:
        clear_place_of_missions(place, user)
        place.delete()
    elif event.verb == EventVerb.updated:
        changed = changed_fields(
            event.before["place"], event.result["body"], PlaceUpdateSpec
        )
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
        chapters = Chapter.objects.filter(pk=mission.chapter_id)
        if mission.chapter_id and not chapters.exists():
            mission.chapter = None
        mission.save()
    else:
        restore_mission_fields(
            event, mission, event.before["mission"], event.result["body"], user
        )
    # The links may have changed since, so two missions could now wait for each other.
    if waits_for_itself(mission.after.all(), mission.external_id):
        raise CycleError


def restore_mission_fields(event, mission, before, after, user):
    """Puts back only what this update changed. Times for single days come last."""
    owner = mission.owner
    changed = changed_fields(before, after, MissionUpdateSpec)
    check_unseen_undo(user, event, mission, changed)
    own = {"after", "place", "chapter", "checklist"}
    fields = {name: value for name, value in changed.items() if name not in own}
    MissionUpdateSpec.model_validate(fields).de_serialize(mission)
    for link, model in (("place", Place), ("chapter", Chapter)):
        if link in changed:
            linked = model.objects.filter(owner=owner, external_id=before[link])
            setattr(mission, link, linked.first() if before[link] else None)
    mission.checklist = checklist_before(
        before.get("checklist", []), after.get("checklist", []), mission.checklist
    )
    # Per date: a date that this event changed goes back to its old entry, or is removed.
    old = {entry["date"]: entry for entry in before["overrides"]}
    new = {entry["date"]: entry for entry in after["overrides"]}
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


def changed_fields(before, after, update_spec):
    """
    The old values of the fields that an event changed. A field that is missing is newer
    than the event.
    """
    return {
        name: before[name]
        for name in update_spec.model_fields
        if name in before and before[name] != after[name]
    }


# Each has a link of its own in `Event`.
RESTORE = {
    "place": restore_place,
    "chapter": restore_chapter,
    "mission": restore_mission,
}
