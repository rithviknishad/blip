"""
Adapted from ohcnetwork/care (care/security/authorization/base.py), MIT License,
Copyright (c) 2026 Open Healthcare Network Foundation.
"""

import inspect


class AuthorizationHandler:
    """
    One subclass per resource. `can_<action>_<resource>(user, obj)` returns a boolean,
    and `get_<resources>(user)` returns a queryset of what the user may see.

    Only the owner may do anything. Sharing would change these methods and nothing else.
    """

    def is_owner(self, user, obj):
        return obj.owner_id == user.id


class AuthorizationController:
    methods = {}

    @classmethod
    def register(cls, handler):
        """Names are global, so a second method of the same name is an error."""
        for name, method in inspect.getmembers(handler(), predicate=inspect.ismethod):
            if name.startswith(("can_", "get_")):
                if name in cls.methods:
                    msg = f"Two authorization handlers define {name}"
                    raise ValueError(msg)
                cls.methods[name] = method
        return handler

    @classmethod
    def call(cls, item, *args, **kwargs):
        if item not in cls.methods:
            msg = f"No authorization handler defines {item}"
            raise ValueError(msg)
        return cls.methods[item](*args, **kwargs)
