"""Server-side OIDC JWT validation and tenant/project principal mapping.

The local SQLite harness keeps its explicit operator bearer token. This module
is the production authentication boundary: it requires a deployment-supplied
JWKS file, verifies issuer/audience/expiry/signing algorithm, and maps only
known role strings. It never discovers keys from an arbitrary request URL.

PyJWT and cryptography are required by the production image. Importing this
module without them produces an actionable error instead of silently accepting a
header or unsigned token.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any

try:
    import jwt
except ImportError as exc:  # pragma: no cover - exercised by image preflight
    raise RuntimeError("production OIDC requires PyJWT and cryptography") from exc


KNOWN_ROLES = frozenset({"viewer", "engineer", "reviewer", "export_officer", "admin"})
ALGORITHMS = ("RS256", "ES256")


@dataclass(frozen=True)
class Principal:
    subject: str
    tenant_id: str
    roles: frozenset[str]
    issuer: str
    project_ids: frozenset[str] = frozenset()

    def has_role(self, role: str) -> bool:
        return role in self.roles


class OidcAuthenticator:
    def __init__(self, *, issuer: str, audience: str, jwks_file: Path):
        if not issuer.startswith("https://"):
            raise ValueError("OIDC issuer must use HTTPS")
        if not audience:
            raise ValueError("OIDC audience is required")
        self.issuer = issuer
        self.audience = audience
        self.jwks_file = jwks_file
        self._keys = self._load_keys()

    def _load_keys(self) -> dict[str, Any]:
        try:
            data = json.loads(self.jwks_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError(f"cannot load OIDC JWKS file: {self.jwks_file}") from exc
        keys = data.get("keys") if isinstance(data, dict) else None
        if not isinstance(keys, list) or not keys:
            raise ValueError("OIDC JWKS must contain a non-empty keys array")
        result: dict[str, Any] = {}
        for raw in keys:
            if not isinstance(raw, dict) or raw.get("kty") not in {"RSA", "EC"}:
                continue
            kid = raw.get("kid")
            alg = raw.get("alg")
            if isinstance(kid, str) and alg in ALGORITHMS:
                result[kid] = jwt.PyJWK.from_dict(raw).key
        if not result:
            raise ValueError("OIDC JWKS contains no supported RS256/ES256 keys")
        return result

    def authenticate(self, token: str) -> Principal:
        if not token or len(token) > 16_384:
            raise ValueError("bearer token is missing or exceeds the request limit")
        try:
            header = jwt.get_unverified_header(token)
            kid = header.get("kid")
            algorithm = header.get("alg")
            if algorithm not in ALGORITHMS or not isinstance(kid, str) or kid not in self._keys:
                raise ValueError("token uses an unapproved algorithm or unknown key id")
            claims = jwt.decode(
                token,
                self._keys[kid],
                algorithms=list(ALGORITHMS),
                audience=self.audience,
                issuer=self.issuer,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except Exception as exc:
            raise ValueError("OIDC token verification failed") from exc

        subject = claims.get("sub")
        tenant_id = claims.get("tenant_id") or claims.get("tid")
        if not isinstance(subject, str) or not subject:
            raise ValueError("OIDC token has no subject")
        if not isinstance(tenant_id, str) or not tenant_id:
            raise ValueError("OIDC token has no tenant_id/tid claim")
        raw_roles = claims.get("roles", [])
        if isinstance(raw_roles, str):
            raw_roles = [raw_roles]
        elif not isinstance(raw_roles, (list, tuple)):
            raw_roles = []
        roles = frozenset(role for role in raw_roles if isinstance(role, str) and role in KNOWN_ROLES)
        raw_projects = claims.get("project_ids", [])
        if isinstance(raw_projects, str):
            raw_projects = [raw_projects]
        elif not isinstance(raw_projects, (list, tuple)):
            raw_projects = []
        projects = frozenset(value for value in raw_projects if isinstance(value, str))
        return Principal(subject, tenant_id, roles, self.issuer, projects)


def authorize_project(principal: Principal, *, tenant_id: str, project_id: str, required_role: str | None = None) -> None:
    """Fail closed on tenant mismatch, project mismatch, or missing role."""
    if principal.tenant_id != tenant_id:
        raise PermissionError("tenant authorization failed")
    if project_id not in principal.project_ids:
        raise PermissionError("project authorization failed")
    if required_role and not principal.has_role(required_role) and not principal.has_role("admin"):
        raise PermissionError("role authorization failed")
