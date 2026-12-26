# 1C Mission API
Phase 1, wave 1, depends on: nothing
Goal: the mission routes work as the contract says, and every change to a mission can be undone.

## Serves
None, supporting work.

## Read first
1. `docs/contracts/README.md`: "Errors", "Command headers", and under "Resources" the parts Mission, `set_days`, `record`, Event and undo
2. `backend/blip/world/api/viewsets/place.py` and `backend/blip/world/tests/test_place_api.py` (copy these)
3. `backend/blip/world/api/viewsets/mission.py` (the stub)
4. `backend/blip/world/api/viewsets/command.py`
5. `backend/blip/world/resources/mission/spec.py` (frozen for you)
6. `backend/blip/world/undo.py`
7. `backend/blip/security/authorization/place.py`
8. `backend/blip/world/tests/test_event_api.py`

## You own
- `backend/blip/world/api/viewsets/mission.py`
- `backend/blip/world/undo.py`, only `restore_mission` and new helper functions
- `backend/blip/security/authorization/mission.py`, and its import line in `authorization/__init__.py`
- `backend/blip/world/tests/test_mission_api.py` and `test_mission_undo.py`

## Build
1. `authorization/mission.py`: class `MissionAccess` with `get_missions`, `can_create_mission`, `can_read_mission`, `can_update_mission`, `can_delete_mission`. Copy `PlaceAccess`.
2. `MissionViewSet`: remove `StubMixin`. Add `get_queryset` (newest first, with `select_related("place")` and `prefetch_related("after")`) and the four `authorize_*` hooks, like `PlaceViewSet`.
3. `validate_data(self, spec, instance=None)`:
   - Call `spec.check_dates(instance)`.
   - If `"after"` is in `spec.model_fields_set`, or on create, set `self.after = self.resolve_after(spec.after or [], own_id)`, where `own_id` is `instance.external_id`, or `spec.id` on create. Otherwise `self.after = None`.
4. `resolve_after(self, ids, own_id)` returns the missions:
   - First: if `own_id` is in `ids`, `CycleError(loc=["after"])`, also on create, where that mission is not saved yet.
   - Then lock the user's missions: `list(Mission.objects.select_for_update().filter(owner=user).order_by("id").values_list("id", flat=True))`, only when `ids` is not empty. This only locks them: `ids` holds external IDs.
   - An ID that is not a mission of this user: `InvalidFieldError("There is no such mission.", loc=["after"])`.
   - If `own_id` can be reached from `ids` by following `after`: `CycleError(loc=["after"])`. Follow links level by level, one query for each level. Deleted missions do not count.
5. `perform_create` and `perform_update`: call `super()`, then `instance.after.set(self.after)` when `self.after` is not None. After an update, clear the prefetch cache with `instance._prefetched_objects_cache = {}`, so the answer shows the new links.
6. `set_days`: `return self.run_command(EventVerb.updated, self.handle_set_days)`. `handle_set_days` gets the object with `for_update=True`, calls `authorize_update(None, instance)`, validates `SetDaysSpec`, and refuses a `once` mission with `InvalidFieldError("Only a repeating mission has times for single days.", loc=["days"])`. It then calls `self.set_event_target(instance)`, stores `self.event.before = self.snapshot(instance)`, merges by date (a sent date replaces the stored one, the rest stay, sorted by date), sets `updated_by`, saves, and returns `Response(self.serialize_retrieve(instance))`.
7. `record`: validate `RecordSpec` first, then `run_command(spec.verb, ...)`. The action gets the object, calls `authorize_update(None, instance)`, sets `self.event.mission`, `self.event.occurrence_date`, and returns `Response(EventReadSpec.serialize(self.event).model_dump(mode="json"))`. It changes no row. Do not check that the date is an occurrence: only the engine knows.
8. `restore_mission(event, user)` in `undo.py`. Get the row with `Mission.all_objects.select_for_update()`. Set `updated_by`.
   - `created`: `mission.delete()`.
   - `deleted`: `deleted = False`. If its place is deleted now, `place = None`. Save.
   - `updated`: put back only what this event changed.
     - Fields in `changed_fields(event, "mission", MissionUpdateSpec)`: take `after` and `place` out first, then `MissionUpdateSpec.model_validate(rest).de_serialize(mission)`.
     - `place`, if this event changed it: the old place if it still exists, or else None.
     - `overrides`: for every date whose entry differs between `event.before["mission"]` and `event.result["body"]`, put back the old entry, or remove the date if there was none. Other dates stay. Do this after the fields, because a change back from `once` needs it.
     - Save, then `after`: the old links that still exist, if `after` was changed.
   - After `deleted` and `updated`: if the mission can now be reached from its own `after`, raise `CycleError()`. The links may have changed since, and two missions that wait for each other would stay locked for good. The transaction takes everything back. Share the walk with `resolve_after`.

## Acceptance
- [ ] `test_mission_api.py` has a test for each: defaults on create; every field and the client's ID; the create validation cases of `test_place_api.py` that fit a mission, and one for each field a mission has alone; dates that do not fit together, on create and on update; list newest first, in pages, with the same number of queries for one mission and for five; update changes only what was sent; null clears `place`; `after` with an unknown mission, another user's mission, itself, a cycle of two, a cycle of three; delete hides it, and it disappears from the `after` of others; another user gets 404 on all routes; signed out gets 401
- [ ] `set_days`: merges, replaces one date, keeps the others, refuses `once`, refuses the same date twice, and returns the first answer when the command is repeated
- [ ] `record`: all four verbs, a wrong verb, and that the event holds `source` and `occurred_at` from the headers
- [ ] `test_mission_undo.py`: undo of create, delete, an update of two fields after a later update of a third, `after`, `place` when that place is gone, `set_days` after a later `set_days` on another date, a change to `once` that had cleared the overrides, a completion, a batch of four commands, and an undo that would make a cycle: 409 `cycle`, and nothing has changed
- [ ] `make contracts` leaves no change in `docs/contracts/`

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=backend/blip/world` | exit 0 |
| `make contracts && git diff --exit-code docs/contracts` | exit 0 |
| `make check` | exit 0 |

## Out of scope
A status in any answer, filters on the list, PUT, checking that a date is an occurrence, any change to a model, a migration or a spec.

## Evidence
`docs/evidence/phase-1/1c.md`
