#!/bin/sh
# Restores one backup into a NEW database and checks it. Never overwrites a database: the
# name is new, and CREATE DATABASE fails when the name is taken.
#
#   restore.sh <file.tar.age>
#
# Environment:
#   AGE_IDENTITY              the private age key file. Keep it off the cluster.
#   BLIP_RESTORE_ADMIN_URL    postgres://... on the server, to the database `postgres`,
#                             with the right to create databases.
#
# Exits 0 only when every table has the same number of rows as the file says.
set -eu

file=${1:?usage: restore.sh <file.tar.age>}
: "${AGE_IDENTITY:?set AGE_IDENTITY to the private key file}"
: "${BLIP_RESTORE_ADMIN_URL:?set BLIP_RESTORE_ADMIN_URL}"

size=$(wc -c < "$file" | tr -d ' ')
if [ "$size" -lt 1024 ]; then
  echo "restore: $file is $size bytes. Not a backup." >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
age -d -i "$AGE_IDENTITY" -o "$work/backup.tar" "$file"
tar -C "$work" -xf "$work/backup.tar"
rm -f "$work/backup.tar"

name="blip_restore_$(date -u +%Y%m%d%H%M%S)"
admin="$BLIP_RESTORE_ADMIN_URL"
# The URL ends in /postgres. The new database has the same server and the same user.
target="${admin%/*}/$name"

psql -X -v ON_ERROR_STOP=1 -d "$admin" -c "CREATE DATABASE \"$name\""
pg_restore --no-owner --no-privileges --exit-on-error -d "$target" "$work/blip.dump"

# Rows of every table now, in the same form as the file's own list.
psql -X -A -t -v ON_ERROR_STOP=1 -d "$target" -c "
  select coalesce(string_agg(format('select %L as table_name, count(*) as rows from %I.%I',
         table_name, table_schema, table_name), ' union all ' order by table_name), 'select null, 0 where false')
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'" > "$work/counts.sql"
psql -X -A -F "$(printf '\t')" -t -v ON_ERROR_STOP=1 -d "$target" -f "$work/counts.sql" > "$work/restored.tsv"

sort -o "$work/counts.tsv" "$work/counts.tsv"
sort -o "$work/restored.tsv" "$work/restored.tsv"
tables=$(wc -l < "$work/counts.tsv" | tr -d ' ')
if ! diff -u "$work/counts.tsv" "$work/restored.tsv"; then
  echo "restore: rows differ from the file in database $name. Not safe to switch over." >&2
  exit 1
fi

echo "restore: $tables tables, every row count matches the file. New database: $name"
echo "restore: to switch over, stop the API, give this database the name of the old one, and"
echo "restore: start the API again. deploy/README.md has the commands. Keep the old database"
echo "restore: until the new one has been used."
