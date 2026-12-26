from django.core.management.base import CommandError
from drf_spectacular.drainage import GENERATOR_STATS
from drf_spectacular.generators import SchemaGenerator
from drf_spectacular.validation import validate_schema

from blip.contracts.files import ContractCommand, as_json


class Command(ContractCommand):
    help = "Writes docs/contracts/openapi.json from the routes and specs."

    def build(self):
        schema = SchemaGenerator().get_schema(request=None, public=True)
        validate_schema(schema)
        if GENERATOR_STATS:
            GENERATOR_STATS.emit_summary()
            msg = "The schema has gaps, listed above."
            raise CommandError(msg)
        return {"openapi.json": as_json(schema)}
