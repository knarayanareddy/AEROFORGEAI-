"""Deployment configuration and fail-closed production readiness checks.

The local harness intentionally has permissive local defaults. A production
profile has no safe implicit defaults: identity, durable storage, artifact
storage, immutable worker identity, TLS origin, and sandbox controls must be
provided by the deployment operator.
"""
from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from .provenance import is_immutable_digest, is_immutable_image_ref

DeploymentProfile = Literal["local", "production"]


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return -1


@dataclass(frozen=True)
class Settings:
    profile: DeploymentProfile = "local"
    public_origin: str = "http://127.0.0.1:5173"
    storage_url: str = "sqlite:///build/job-service/jobs.sqlite3"
    artifact_store_url: str = "file://build/job-service/runs"
    oidc_issuer: str = ""
    oidc_audience: str = ""
    oidc_jwks_file: str = ""
    worker_image: str = ""
    worker_image_digest: str = ""
    signing_key_ref: str = ""
    network_disabled: bool = False
    worker_rootless: bool = False
    worker_read_only_root: bool = False
    worker_seccomp_profile: str = ""
    max_concurrent_jobs: int = 1
    retention_days: int = 30
    request_max_bytes: int = 1_048_576
    rate_limit_per_minute: int = 120

    @classmethod
    def from_env(cls) -> "Settings":
        profile = os.getenv("AEROFORGE_DEPLOYMENT_PROFILE", "local").lower()
        if profile not in {"local", "production"}:
            raise ValueError("AEROFORGE_DEPLOYMENT_PROFILE must be local or production")
        return cls(
            profile=profile,  # type: ignore[arg-type]
            public_origin=os.getenv("AEROFORGE_PUBLIC_ORIGIN", cls.public_origin),
            storage_url=os.getenv("AEROFORGE_STORAGE_URL", cls.storage_url),
            artifact_store_url=os.getenv("AEROFORGE_ARTIFACT_STORE_URL", cls.artifact_store_url),
            oidc_issuer=os.getenv("AEROFORGE_OIDC_ISSUER", ""),
            oidc_audience=os.getenv("AEROFORGE_OIDC_AUDIENCE", ""),
            oidc_jwks_file=os.getenv("AEROFORGE_OIDC_JWKS_FILE", ""),
            worker_image=os.getenv("AEROFORGE_WORKER_IMAGE", ""),
            worker_image_digest=os.getenv("AEROFORGE_WORKER_IMAGE_DIGEST", ""),
            signing_key_ref=os.getenv("AEROFORGE_SIGNING_KEY_REF", ""),
            network_disabled=os.getenv("AEROFORGE_WORKER_NETWORK_DISABLED", "false").lower() == "true",
            worker_rootless=os.getenv("AEROFORGE_WORKER_ROOTLESS", "false").lower() == "true",
            worker_read_only_root=os.getenv("AEROFORGE_WORKER_READ_ONLY_ROOT", "false").lower() == "true",
            worker_seccomp_profile=os.getenv("AEROFORGE_WORKER_SECCOMP_PROFILE", ""),
            max_concurrent_jobs=_env_int("AEROFORGE_MAX_CONCURRENT_JOBS", 1),
            retention_days=_env_int("AEROFORGE_RETENTION_DAYS", 30),
            request_max_bytes=_env_int("AEROFORGE_REQUEST_MAX_BYTES", 1_048_576),
            rate_limit_per_minute=_env_int("AEROFORGE_RATE_LIMIT_PER_MINUTE", 120),
        )


def _is_https(url: str) -> bool:
    return urlparse(url).scheme == "https"


def _is_postgres(url: str) -> bool:
    return urlparse(url).scheme in {"postgres", "postgresql"}


def _is_content_addressed_store(url: str) -> bool:
    return urlparse(url).scheme in {"s3", "gs", "az", "https"}


def _is_kms_reference(value: str) -> bool:
    return urlparse(value).scheme in {"kms", "awskms", "gcp-kms", "azure-keyvault", "hsm", "secret"}


def production_findings(settings: Settings) -> list[str]:
    """Return every production configuration gap; never return a partial pass."""
    findings: list[str] = []
    if settings.profile != "production":
        findings.append("deployment profile is not production")
    if not _is_https(settings.public_origin):
        findings.append("public origin must use HTTPS")
    if not _is_postgres(settings.storage_url):
        findings.append("metadata storage must be PostgreSQL, not SQLite or a local file")
    if not _is_content_addressed_store(settings.artifact_store_url):
        findings.append("artifact store must be an approved durable object-store URL")
    if not settings.oidc_issuer or not _is_https(settings.oidc_issuer):
        findings.append("OIDC issuer must be configured over HTTPS")
    if not settings.oidc_audience:
        findings.append("OIDC audience is missing")
    if not settings.oidc_jwks_file:
        findings.append("OIDC JWKS file/reference is missing")
    elif not Path(settings.oidc_jwks_file).is_file():
        findings.append("OIDC JWKS file does not exist")
    if not settings.worker_image:
        findings.append("worker image is missing")
    elif not is_immutable_image_ref(settings.worker_image):
        findings.append("worker image must be an immutable repository@sha256:<64 lowercase hex> reference")
    if not is_immutable_digest(settings.worker_image_digest):
        findings.append("worker image digest must be an immutable sha256 digest")
    if not _is_kms_reference(settings.signing_key_ref):
        findings.append("signing key must be referenced through an approved KMS/HSM secret reference")
    if not settings.network_disabled:
        findings.append("worker network isolation is not enabled")
    if not settings.worker_rootless:
        findings.append("worker rootless execution is not enabled")
    if not settings.worker_read_only_root:
        findings.append("worker read-only root filesystem is not enabled")
    if not settings.worker_seccomp_profile:
        findings.append("worker seccomp/AppArmor profile is missing")
    if settings.max_concurrent_jobs < 1:
        findings.append("max concurrent jobs must be positive")
    if settings.retention_days < 1:
        findings.append("retention days must be positive")
    if not 1_024 <= settings.request_max_bytes <= 16_777_216:
        findings.append("request_max_bytes must be between 1 KiB and 16 MiB")
    if not 1 <= settings.rate_limit_per_minute <= 100_000:
        findings.append("rate_limit_per_minute must be between 1 and 100000")
    return findings


def readiness_report(settings: Settings | None = None) -> dict[str, object]:
    settings = settings or Settings.from_env()
    findings = production_findings(settings)
    return {
        "schema": "aeroforge.deployment-readiness.v1",
        "profile": settings.profile,
        "ready": not findings,
        "findings": findings,
        "controls": {
            "durable_metadata": _is_postgres(settings.storage_url),
            "durable_artifacts": _is_content_addressed_store(settings.artifact_store_url),
            "oidc": bool(settings.oidc_issuer and settings.oidc_audience and settings.oidc_jwks_file),
            "immutable_worker": is_immutable_digest(settings.worker_image_digest),
            "sandbox": settings.network_disabled and settings.worker_rootless and settings.worker_read_only_root and bool(settings.worker_seccomp_profile),
        },
    }


def require_production(settings: Settings | None = None) -> Settings:
    settings = settings or Settings.from_env()
    findings = production_findings(settings)
    if findings:
        raise RuntimeError("production configuration is incomplete:\n" + "\n".join(f"- {item}" for item in findings))
    return settings
