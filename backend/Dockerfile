FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Instalar dependencias primero para aprovechar la cache de capas
COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY . .

EXPOSE 8000

# `scripts.migrar` y no `alembic upgrade head`: la imagen de una versión anterior
# tiene que poder arrancar con la base ya migrada por una más nueva (Rollback).
CMD python -m scripts.migrar && python -m scripts.startup_seed && uvicorn app.main:app --host 0.0.0.0 --port 8000 --ws-max-size 65536
