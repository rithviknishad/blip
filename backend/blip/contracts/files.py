import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


def as_json(data):
    """The one way a contract file is written, so that a diff shows only real changes."""
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


class ContractCommand(BaseCommand):
    """Writes generated contract files. With --check it only compares them."""

    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument(
            "--check",
            action="store_true",
            help="Change nothing, and fail if a file is out of date.",
        )

    def build(self):
        """Every file as {path under docs/contracts: content}."""
        raise NotImplementedError

    def extra_files(self, files):
        """Generated files on disk that `files` no longer has."""
        return []

    def handle(self, *args, check, **options):
        files = self.build()
        stale = []
        for name, content in files.items():
            path = settings.CONTRACTS_DIR / name
            if not path.exists() or path.read_text() != content:
                stale.append(name)
                if not check:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(content)
        for path in self.extra_files(files):
            stale.append(str(path.relative_to(settings.CONTRACTS_DIR)))
            if not check:
                path.unlink()

        if check and stale:
            msg = f"Out of date: {', '.join(stale)}. Run `make -C backend contracts`."
            raise CommandError(msg)
        if options["verbosity"]:
            self.stdout.write(f"{len(files)} checked, {len(stale)} changed.")
