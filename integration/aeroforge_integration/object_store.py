"""Content-addressed artifact-store contract.

The local implementation is useful for tests and operator dry runs. Production
must use an encrypted, access-controlled S3-compatible store and keep only the
object key/digest in PostgreSQL. The interface makes that replacement explicit
without pretending a local directory is durable storage.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import tempfile
from typing import Protocol


@dataclass(frozen=True)
class StoredArtifact:
    sha256: str
    bytes: int
    object_key: str


class ArtifactStore(Protocol):
    def put(self, data: bytes, *, media_type: str) -> StoredArtifact: ...
    def get(self, sha256: str) -> bytes: ...
    def delete(self, sha256: str) -> None: ...


class LocalContentAddressedStore:
    """Test-only store; not a production durability or access-control boundary."""

    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(self.root, 0o700)

    def _path(self, digest: str) -> Path:
        if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise ValueError("artifact digest must be lowercase SHA-256")
        path = (self.root / digest[:2] / digest).resolve()
        if self.root not in path.parents:
            raise ValueError("artifact path escapes the store root")
        return path

    def put(self, data: bytes, *, media_type: str) -> StoredArtifact:
        del media_type  # media type belongs in PostgreSQL metadata.
        digest = hashlib.sha256(data).hexdigest()
        destination = self._path(digest)
        destination.parent.mkdir(mode=0o700, exist_ok=True)
        if destination.exists():
            existing = destination.read_bytes()
            if hashlib.sha256(existing).hexdigest() != digest:
                raise IOError("existing content-addressed object is corrupted")
        else:
            fd, temporary = tempfile.mkstemp(prefix=f".{digest}.", dir=destination.parent)
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.chmod(temporary, 0o600)
                os.replace(temporary, destination)
            finally:
                try:
                    os.unlink(temporary)
                except FileNotFoundError:
                    pass
        return StoredArtifact(digest, len(data), f"sha256/{digest[:2]}/{digest}")

    def get(self, sha256: str) -> bytes:
        path = self._path(sha256)
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != sha256:
            raise IOError("artifact digest mismatch; refusing corrupted object")
        return data

    def delete(self, sha256: str) -> None:
        self._path(sha256).unlink(missing_ok=True)
