#!/bin/sh
exec uv run --no-project --with anthropic --with jsonschema --with websockets python "$(dirname "$0")/listen.py" "$@"
