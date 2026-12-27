# Misma versión mayor que el servidor: pg_dump se niega a respaldar uno más nuevo que él.
FROM postgres:16-alpine

RUN apk add --no-cache age rclone tzdata

COPY common.sh backup.sh restore.sh /opt/backup/
RUN chmod +x /opt/backup/*.sh \
  && ln -s /opt/backup/backup.sh /usr/local/bin/backup \
  && ln -s /opt/backup/restore.sh /usr/local/bin/restore

# Las credenciales del destino viven aquí, en un volumen, y no en el .env.
ENV RCLONE_CONFIG=/config/rclone/rclone.conf

ENTRYPOINT []
CMD ["backup", "schedule"]
