FROM python:3.12-slim
WORKDIR /app
COPY cloud_remote.py limits.py host_limits.py server.py router.py manage.py LICENSE-Yoga2 ./
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
ENV MCPTUNNEL_DATA_DIR=/data MCPTUNNEL_BIND=0.0.0.0 MCPTUNNEL_PORT=8080 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080
CMD ["python", "server.py"]
