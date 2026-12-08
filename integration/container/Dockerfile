# CAD/mesh adapter image. Runtime image digest must be recorded by the operator
# before a result is described as reproducible. This image deliberately does
# not bundle SU2; the solver remains a separate, independently versioned tool.
FROM python:3.11.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONNOUSERSITE=1 \
    PYTHONPATH=/opt/aeroforge

RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglu1-mesa libxrender1 libxext6 libsm6 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 aeroforge \
 && useradd --uid 10001 --gid 10001 --create-home --shell /usr/sbin/nologin aeroforge

# This lock includes the exact CAD/mesh engines and Python dependencies. The
# image digest and OS-package inventory still must be captured for run provenance.
COPY integration/requirements.lock /tmp/requirements.lock
RUN python -m pip install --no-cache-dir --disable-pip-version-check -r /tmp/requirements.lock \
 && rm /tmp/requirements.lock

COPY integration/aeroforge_integration /opt/aeroforge/aeroforge_integration
USER 10001:10001
WORKDIR /work
ENTRYPOINT ["python"]
