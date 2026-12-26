#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""

import os
import sys

from django.core.management import execute_from_command_line


def main():
    # Same rule as Care: tests use the test settings, everything else the local ones.
    # An exported DJANGO_SETTINGS_MODULE wins over both.
    settings = "test" if sys.argv[1:2] == ["test"] else "local"
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", f"config.settings.{settings}")
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
