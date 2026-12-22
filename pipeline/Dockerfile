FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

COPY pipeline/requirements.txt /app/pipeline/requirements.txt
RUN pip install --no-cache-dir -r /app/pipeline/requirements.txt \
    && python -m playwright install --with-deps chromium

COPY pipeline /app/pipeline

RUN mkdir -p /app/pipeline/out

ENTRYPOINT ["python", "-m", "pipeline"]
CMD ["run"]
