# Runs the nightly backup and the restore. Built from the official PostgreSQL 17 image, so
# pg_dump and psql match the server. Adds age (encryption) and rclone (copying).
# Build: docker build -f deploy/backup/Dockerfile -t registry.example.com/blip/backup:<tag> deploy/backup
FROM postgres:17-alpine
RUN apk add --no-cache age rclone
COPY backup.sh restore.sh /usr/local/bin/
RUN chmod 0555 /usr/local/bin/backup.sh /usr/local/bin/restore.sh
USER postgres
