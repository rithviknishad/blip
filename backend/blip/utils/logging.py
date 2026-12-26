import logging
import re

REQUEST_LINE = re.compile(r"^([A-Z]+ [^ ?]+)\?\S*")


class WithoutQueryString(logging.Filter):
    """Cuts `?...` from logged request lines, because it can hold a position."""

    def filter(self, record):
        if isinstance(record.args, tuple):
            record.args = tuple(
                REQUEST_LINE.sub(r"\1", arg) if isinstance(arg, str) else arg
                for arg in record.args
            )
        return True
