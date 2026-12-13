import json
from pathlib import Path
import tempfile
import time
import unittest

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization

from aeroforge_integration.config import Settings, production_findings, readiness_report
from aeroforge_integration.oidc import OidcAuthenticator, Principal, authorize_project


class ConfigAndOidcTests(unittest.TestCase):
    def test_production_config_fails_closed_without_operator_inputs(self):
        settings = Settings(profile="production")
        findings = production_findings(settings)
        self.assertIn("metadata storage must be PostgreSQL, not SQLite or a local file", findings)
        self.assertFalse(readiness_report(settings)["ready"])

    def test_oidc_verifies_claims_and_drops_unknown_roles(self):
        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = private.public_key()
        public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(public)
        key = json.loads(public_jwk)
        key["kid"] = "test-key"
        key["alg"] = "RS256"
        with tempfile.TemporaryDirectory() as tmp:
            jwks = Path(tmp) / "jwks.json"
            jwks.write_text(json.dumps({"keys": [key]}), encoding="utf-8")
            auth = OidcAuthenticator(
                issuer="https://issuer.example.test",
                audience="aeroforge",
                jwks_file=jwks,
            )
            token = jwt.encode(
                {
                    "iss": "https://issuer.example.test",
                    "aud": "aeroforge",
                    "sub": "user-1",
                    "tenant_id": "tenant-1",
                    "roles": ["engineer", "superuser"],
                    "project_ids": ["project-1"],
                    "iat": int(time.time()),
                    "exp": int(time.time()) + 600,
                },
                private,
                algorithm="RS256",
                headers={"kid": "test-key"},
            )
            # Freeze PyJWT's current time-independent claim check by using a
            # future test token only when the process date is before it.
            principal = auth.authenticate(token)
            self.assertEqual(principal.subject, "user-1")
            self.assertEqual(principal.tenant_id, "tenant-1")
            self.assertEqual(principal.roles, frozenset({"engineer"}))
            authorize_project(principal, tenant_id="tenant-1", project_id="project-1", required_role="engineer")
            with self.assertRaises(PermissionError):
                authorize_project(principal, tenant_id="other", project_id="project-1")
            with self.assertRaises(PermissionError):
                authorize_project(principal, tenant_id="tenant-1", project_id="project-2")
            with self.assertRaises(PermissionError):
                authorize_project(
                    Principal(principal.subject, principal.tenant_id, frozenset({"admin"}), principal.issuer),
                    tenant_id="tenant-1",
                    project_id="project-1",
                )


if __name__ == "__main__":
    unittest.main()
