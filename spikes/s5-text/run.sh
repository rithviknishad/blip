#!/bin/sh
exec uv run --no-project --with anthropic --with jsonschema python "$(dirname "$0")/run.py" "$@"
