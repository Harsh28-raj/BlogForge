FROM python:3.12-slim AS build
WORKDIR /build
COPY requirements.txt .
RUN python -m venv /venv && /venv/bin/pip install --no-cache-dir -r requirements.txt

FROM python:3.12-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PORT=8000
RUN useradd --system --uid 10001 --home-dir /srv blogforge \
    && mkdir -p /srv/data && chown blogforge /srv/data
WORKDIR /srv
COPY --from=build /venv /venv
COPY app ./app
USER blogforge
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD \
    ["python", "-c", "import os, urllib.request as u; u.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/v1/health', timeout=4)"]
# One worker: running jobs and their live events are held in the process that started them.
# The app reads forwarding headers itself, so uvicorn must not rewrite the client address.
# Keep-alive outlasts typical proxy idle times, so a proxy never reuses a connection being closed.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1 --no-proxy-headers --timeout-keep-alive 75 --timeout-graceful-shutdown 10"]
