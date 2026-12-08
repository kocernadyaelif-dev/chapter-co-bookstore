ARG BASE_IMAGE=python:3.11-slim
FROM ${BASE_IMAGE}
ARG APP_REVISION=local
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SHOP_DB=/data/shop.sqlite3 APP_REVISION=${APP_REVISION}
WORKDIR /app
COPY requirements-runtime.txt ./
RUN pip install --no-cache-dir -r requirements-runtime.txt && groupadd --gid 10001 shop && useradd --uid 10001 --gid shop --no-create-home shop && mkdir -p /data && chown shop:shop /data
COPY app.py db.py ./
COPY sql ./sql
COPY static ./static
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=6 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2).read()"
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "1", "--threads", "4", "--access-logfile", "-", "--error-logfile", "-", "app:create_app()"]
