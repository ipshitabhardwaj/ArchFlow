# Development image for the ArchFlow API. Build context: repository root (schemas/ is read at runtime).
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY schemas/ /app/schemas/
RUN useradd --system --uid 10001 archflow
USER archflow
EXPOSE 8000
# One worker on purpose: rate limits are process-local (docs/collab/security.md).
CMD ["uvicorn", "archflow_api.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header"]
