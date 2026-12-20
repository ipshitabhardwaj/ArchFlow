"""Structural validation of model documents against the generated JSON Schemas.

JSON Schema cannot authorize execution (ADR 001). It is a server-side bound on
shape and size; the browser contract parser and the Worker still validate the
document before any simulation.
"""

import json
from functools import lru_cache

from fastapi import HTTPException
from jsonschema import Draft202012Validator

from .config import get_settings
from .security import canonical

KINDS = {1: ("manifest.schema.json", "serial-v1"), 2: ("distributed.schema.json", "distributed-v2")}


@lru_cache
def _validator(name: str) -> Draft202012Validator:
    schema = json.loads((get_settings().schema_dir / name).read_text(encoding="utf-8"))
    return Draft202012Validator(schema)


def bounded_json(value, limit: int, what: str) -> int:
    try:
        size = len(canonical(value).encode())
    except (ValueError, TypeError, RecursionError):
        raise HTTPException(422, f"{what} is not valid finite JSON")
    if size > limit:
        raise HTTPException(413, f"{what} exceeds {limit} bytes")
    return size


def validate_model(document: dict) -> str:
    bounded_json(document, get_settings().max_version_bytes, "Document")
    version = document.get("version")
    if version not in KINDS:
        raise HTTPException(422, "Unsupported document version")
    errors = sorted(_validator(KINDS[version][0]).iter_errors(document), key=lambda e: list(map(str, e.path)))
    if errors:
        detail = [f"{'/'.join(map(str, e.path)) or '<root>'}: {e.message[:160]}" for e in errors[:5]]
        raise HTTPException(422, {"message": "Document does not match its schema", "errors": detail})
    return KINDS[version][1]
