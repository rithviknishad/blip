"""
What an agent with a key may do and see (ADR 0027). The rules stand here, and
`blip.users.middleware.AgentGate` applies them to every request, so that a new route is
closed to keys until somebody opens it here, and what is private stays out of its answers.

Whoever signs in with a password is not touched by any of this.
"""

from dataclasses import dataclass

from blip.utils.exceptions import InvalidFieldError

READ = frozenset({"GET"})
WRITE = frozenset({"GET", "POST", "PATCH", "DELETE"})
REPLACE = frozenset({"PUT"})
ASK = frozenset({"POST"})


@dataclass(frozen=True)
class Door:
    """`methods` is what a key may send. `public`: nothing in the answer is the person's."""

    methods: frozenset = READ
    public: bool = False


# Every route that a key opens, by its name in the URL conf. Not here: signing in and out,
# the keys themselves, the morning brief and the voice, which no agent needs.
DOORS = {
    "user-me": Door(),
    "place-list": Door(WRITE),
    "place-detail": Door(WRITE),
    "place-search-external": Door(public=True),
    "mission-list": Door(WRITE),
    "mission-detail": Door(WRITE),
    "mission-set-days": Door(WRITE),
    "mission-record": Door(WRITE),
    "mission-tick": Door(WRITE),
    "chapter-list": Door(WRITE),
    "chapter-detail": Door(WRITE),
    "chapter-move": Door(WRITE),
    "chapter-tick": Door(WRITE),
    "event-list": Door(),
    "event-undo": Door(WRITE),
    # By its name, and never by its cell: otherwise a key could try out where areas are.
    # The list stays closed. Areas come by themselves on a ride, so their names say where
    # somebody has been.
    "area-by-name": Door(ASK),
    "ai-command": Door(WRITE),
    "ai-status": Door(),
    # An agent that changes the day changes what the phone tells. A key that is read only
    # sends nothing but GET. Which phone that is, and where, no key gets to know.
    "alert-plan": Door(REPLACE),
}

# Fields that say where somebody is or lives, or hold what only they may read. A new field
# of that kind goes in here.
PRIVATE = frozenset({"latitude", "longitude", "notes", "cell", "file"})


def without_private(data):
    """
    A copy in which null stands for each private value. An empty note stays empty, so null
    means: there is something here that you can't see.
    """
    if isinstance(data, dict):
        private = PRIVATE
        if "latitude" in data:
            # "Saved where I was", with the date, says where somebody was and when.
            private = PRIVATE | {"source"}
        elif "cell" in data:
            # An area can come by itself on a ride, so its time says when they went there.
            private = PRIVATE | {"created_date", "modified_date"}
        return {
            name: None if name in private and value != "" else without_private(value)
            for name, value in data.items()
        }
    if isinstance(data, (list, tuple)):
        return [without_private(item) for item in data]
    return data


UNSEEN = (
    "There is something here that a key can't see, so it can't change it. The person can "
    "do it in the app."
)


def check_unseen(user, instance, names):
    """A key may not replace a value that it can't see. It would be lost unnoticed."""
    if user.agent_key is None:
        return
    for name in sorted(PRIVATE.intersection(names)):
        if getattr(instance, name) not in ("", None):
            raise InvalidFieldError(UNSEEN, loc=[name])


def check_unseen_undo(user, event, instance, names):
    """
    The same for undoing an update. What an agent wrote itself it may take back, as long
    as nobody has changed it since.
    """
    if user.agent_key is None:
        return
    for name in PRIVATE.intersection(names):
        own = event.source == "agent"
        if not own or getattr(instance, name) != event.result["body"][name]:
            raise InvalidFieldError(UNSEEN)
