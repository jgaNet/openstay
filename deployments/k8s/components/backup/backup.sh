#!/bin/sh
# Sends the dump the init container made to the bucket, through rclone's crypt remote `backup` (ADR 201): what leaves the cluster is
# encrypted with a passphrase the cluster holds and the bucket never sees. Its name says when it was made; the bucket's own lifecycle
# rule says how long it is kept.
set -eu
dump=${BACKUP_DUMP:-/backup/akoste.dump}
name="akoste/$(date -u +%Y/%m)/akoste-$(date -u +%Y%m%dT%H%M%SZ).dump"
size=$(wc -c < "$dump")
# The credentials may only write: the bucket is never listed nor read from here.
rclone copyto "$dump" "backup:$name" --s3-no-check-bucket --no-check-dest --retries 3 --low-level-retries 10
echo "Backup sent: $name ($size bytes)"
