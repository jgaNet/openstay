#!/bin/sh
# Restores a backup into an EMPTY database, from a person's machine (ADR 201, the runbook in ../../README.md, "Backups"):
#   restore.sh <object, as the backup job named it> <URL of the empty database to restore into>
# with rclone's remote `backup` configured as the job's is (the same RCLONE_CONFIG_* variables, the passphrases kept outside the
# cluster), pg_restore and psql 16 on the path. It fetches and decrypts the dump, restores it, releases the outbox claims, checks the
# database (check.sql), and says how long each step took. It never touches a database that holds tables already.
set -eu
object=${1:?the object to restore, e.g. akoste/2026/12/akoste-20261222T021700Z.dump}
target=${2:?the URL of the empty database to restore into}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
start=$(date +%s)
step() { echo "[$(( $(date +%s) - start ))s] $*"; }

tables=$(psql "$target" -Atc "SELECT COUNT(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")
if [ "$tables" != "0" ]; then echo "The target database holds $tables tables: restore into an empty one." >&2; exit 1; fi

step "Fetching and decrypting $object"
rclone copyto "backup:$object" "$work/akoste.dump"
step "Restoring ($(wc -c < "$work/akoste.dump") bytes)"
pg_restore --no-owner --no-privileges --exit-on-error -d "$target" "$work/akoste.dump"
step "Releasing the outbox claims"
psql "$target" -v ON_ERROR_STOP=1 -q -f "$here/release.sql"
step "Checking"
psql "$target" -v ON_ERROR_STOP=1 -q -f "$here/check.sql"
step "Restored"
