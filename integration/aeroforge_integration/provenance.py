"""Shared immutable-runtime checks used by bundle and evidence gates."""
from __future__ import annotations

import re
from typing import Any

IMMUTABLE_SHA256 = re.compile(r"^sha256:[0-9a-f]{64}$")
IMMUTABLE_IMAGE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9./:_-]*@sha256:[0-9a-f]{64}$")
_BAD_IDENTITY = frozenset({"", "UNRECORDED", "MISSING", "MALFORMED", "UNKNOWN"})


def is_immutable_digest(value: Any) -> bool:
    return isinstance(value, str) and bool(IMMUTABLE_SHA256.fullmatch(value))


def is_immutable_image_ref(value: Any) -> bool:
    return isinstance(value, str) and bool(IMMUTABLE_IMAGE.fullmatch(value))


def is_runner_identity(value: Any) -> bool:
    if isinstance(value, dict):
        status = value.get("status")
        if not value or (status is not None and str(status).upper() in _BAD_IDENTITY):
            return False
        # Accept attestation formats from the deployment platform, but require
        # at least one identifying field rather than treating any JSON object as
        # proof that a runner was identified.
        return any(value.get(field) not in (None, "") for field in (
            "runner_id", "runner_name", "id", "identity", "hostname", "image_ref", "operator", "captured_at",
        ))
    if isinstance(value, str):
        # A short externally managed runner name is acceptable; a path that was
        # supposed to point to an attestation file is not.
        return value not in _BAD_IDENTITY and "/" not in value and "\\" not in value
    return False


def runtime_is_complete(runtime: Any) -> bool:
    return (
        isinstance(runtime, dict)
        and is_immutable_digest(runtime.get("image_digest"))
        and is_runner_identity(runtime.get("runner_identity"))
        and runtime.get("provenance_status") in {"RECORDED", "ATTESTED"}
    )
