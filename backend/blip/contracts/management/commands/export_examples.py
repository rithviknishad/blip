from django.conf import settings
from django.core.management.base import CommandError
from drf_spectacular.generators import SchemaGenerator

from blip.contracts.examples import build_examples
from blip.contracts.files import ContractCommand, as_json


class Command(ContractCommand):
    help = (
        "Writes docs/contracts/examples/: `<operation ID>.json` for every route that "
        "returns JSON, and `index.json`, which lists every route with its status."
    )

    def build(self):
        examples = build_examples()
        files, index = {}, []
        schema = SchemaGenerator().get_schema(request=None, public=True)
        for path, methods in schema["paths"].items():
            for method, operation in methods.items():
                name = operation["operationId"]
                status = next(code for code in operation["responses"] if code.isdigit())
                content_type = next(
                    iter(operation["responses"][status].get("content", {})), None
                )
                file = None
                if content_type == "application/json":
                    if name not in examples:
                        msg = f"blip/contracts/examples.py has no example for {name}."
                        raise CommandError(msg)
                    file = f"{name}.json"
                    body = examples.pop(name).model_dump(mode="json")
                    files[f"examples/{file}"] = as_json(body)
                index.append(
                    {
                        "operation_id": name,
                        "method": method.upper(),
                        "path": path,
                        "status": int(status),
                        "content_type": content_type,
                        "file": file,
                    }
                )
        if examples:
            msg = f"There is no route for these examples: {', '.join(examples)}."
            raise CommandError(msg)
        return {"examples/index.json": as_json(index), **files}

    def extra_files(self, files):
        folder = settings.CONTRACTS_DIR / "examples"
        return [
            path
            for path in sorted(folder.glob("*.json"))
            if f"examples/{path.name}" not in files
        ]
