#!/bin/sh
# One backup: dump, count the rows of every table, pack both, encrypt for the public key,
# copy to the remote, and keep 14 daily and 8 weekly files. Exits non-zero on any problem.
#
# Environment:
#   PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE  the database (PGPASSWORD comes from a secret)
#   BLIP_AGE_RECIPIENT   the public age key, from a ConfigMap. Never the private key.
#   BLIP_BACKUP_REMOTE   an rclone remote and path, such as s3:blip-backups. Its settings come
#                        from the file at RCLONE_CONFIG (the secret blip-backup).
set -eu

KEEP_DAILY=14
KEEP_WEEKLY=8
MIN_BYTES=1024

: "${BLIP_AGE_RECIPIENT:?set BLIP_AGE_RECIPIENT}"
: "${BLIP_BACKUP_REMOTE:?set BLIP_BACKUP_REMOTE}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
name="blip-$stamp"

# A new pod may start before the cluster lets it through to the database.
tries=0
until pg_isready -q -t 3; do
  tries=$((tries + 1))
  if [ "$tries" -ge 40 ]; then
    echo "backup: the database at $PGHOST does not answer after 2 minutes" >&2
    exit 1
  fi
  sleep 3
done

# The dump in the custom format, so restore.sh can pick tables.
pg_dump --format=custom --no-owner --file="$work/blip.dump"

# The file's own list: the rows of every table, as the database holds them after the dump.
psql -X -A -t -v ON_ERROR_STOP=1 -c "
  select coalesce(string_agg(format('select %L as table_name, count(*) as rows from %I.%I',
         table_name, table_schema, table_name), ' union all ' order by table_name), 'select null, 0 where false')
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'" > "$work/counts.sql"
psql -X -A -F "$(printf '\t')" -t -v ON_ERROR_STOP=1 -f "$work/counts.sql" > "$work/counts.tsv"

# Checked before packing: an archive is never small, whatever is in it.
size=$(wc -c < "$work/blip.dump" | tr -d ' ')
if [ "$size" -lt "$MIN_BYTES" ] || [ ! -s "$work/counts.tsv" ]; then
  echo "backup: the dump has $size bytes and $(wc -l < "$work/counts.tsv" | tr -d ' ') tables. Not copied." >&2
  exit 1
fi

tar -C "$work" -cf "$work/$name.tar" blip.dump counts.tsv
age -r "$BLIP_AGE_RECIPIENT" -o "$work/$name.tar.age" "$work/$name.tar"
rm -f "$work/$name.tar"

size=$(wc -c < "$work/$name.tar.age" | tr -d ' ')
rclone copyto "$work/$name.tar.age" "$BLIP_BACKUP_REMOTE/daily/$name.tar.age"
if [ "$(date -u +%u)" = "7" ]; then
  rclone copyto "$work/$name.tar.age" "$BLIP_BACKUP_REMOTE/weekly/$name.tar.age"
fi

# Names carry the time, so the newest sort last. Delete everything older than the kept ones.
prune() {
  rclone lsf --files-only "$BLIP_BACKUP_REMOTE/$1/" | sort | head -n "-$2" | while read -r old; do
    [ -n "$old" ] && rclone deletefile "$BLIP_BACKUP_REMOTE/$1/$old"
  done
  return 0
}
prune daily "$KEEP_DAILY"
prune weekly "$KEEP_WEEKLY"

echo "backup: $name.tar.age, $size bytes, copied to $BLIP_BACKUP_REMOTE"
