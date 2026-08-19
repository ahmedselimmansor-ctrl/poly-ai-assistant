FROM python:3.12-slim AS base

# psycopg[binary] needs no build toolchain, so the image stays slim. Alembic
# runs at startup, not at build time, because the database does not exist yet
# when the image is built.
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY migrations ./migrations
COPY alembic.ini .

# Non-root. The service writes nothing to disk.
RUN useradd --system --uid 10001 rag && chown -R rag:rag /srv
USER rag

EXPOSE 8080
# Migrate then serve. If the migration fails the container exits rather than
# serving against a schema it does not understand.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8080 --workers 2"]
