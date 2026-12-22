# 201. The database is backed up every night, encrypted, outside the cluster

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F11 of the audit of
21 December 2026, step 5) and asked for it: « Enchaîne sur la PR 5 ». The plan's questions on OVH (a snapshot already taken? a
bucket? a managed PostgreSQL?) and on the objectives (a recovery point of 15 minutes, a recovery time of 2 hours) were not answered
then: this decision held whatever the answers, and said what changes with them. The maintainer answered them on 22 December 2026: an
OVH Object Storage bucket, the database staying in the cluster, a recovery point of 24 hours and a recovery time of 4 hours.

## Context

PostgreSQL runs in the cluster, one instance, its data on one 10 GiB volume (`deployments/k8s/base/postgres.yaml`). Nothing in the
repository backed it up: the deployment's README said so ("schedule `pg_dump` … before real data lives there"). A lost volume, a
deleted namespace or a mistaken statement lost every booking, payment and account, and what the payment provider holds of them could
not be told apart from what Akoste no longer knew.

## Decision

- **A nightly logical backup.** A CronJob, `postgres-backup`, at 02:17 UTC: `pg_dump -Fc` of the database, checked readable by
  `pg_restore --list` before anything is sent, then sent by rclone to an S3-compatible bucket (OVH Object Storage), named by the time
  it was made (`akoste/YYYY/MM/akoste-<time>.dump`).
- **Encrypted before it leaves the cluster**, by rclone's `crypt` remote, with two passphrases the cluster holds (in the Secret
  `akoste-backup`) and that are kept outside it too: the bucket never sees a readable dump. The plan proposed age, with only the
  public key in the cluster; no pinned image holds age, pg_dump and an S3 client together, and a passphrase in the cluster is the
  same secret as the database's own password there. The cluster can only write to the bucket: its S3 user may `PutObject` and
  nothing else, so whoever holds the cluster cannot read nor delete a backup; the bucket's lifecycle rule keeps 35 days.
- **The pod is held like the others** (ADR 158): pinned images (`postgres:16` by its digest, `rclone/rclone:1.68.2` by its index
  digest), no Kubernetes token, non-root, read-only root filesystem, no capability; its network policy reaches PostgreSQL and the
  internet on 443, never a private range; PostgreSQL accepts it beside the API.
- **A restore is a script and a check**: `restore.sh` restores into an empty database only, releases the outbox claims
  (`release.sql`, ADR 184), and runs `check.sql`, which refuses a database with a staged or claimed outbox entry, a night booked by no
  booking or a payment of no booking. It says how long each step took: the recovery time, measured.
- **An alert**: the workflow `backup-check`, every morning, fails when the last success of the CronJob is older than 26 hours, once
  the repository variable `BACKUPS` is `on`; GitHub emails the repository's owner. Until then it warns that there is no backup.
- **Off until it is set up**: the CronJob is a kustomize component that production takes once the bucket, the Secret and the
  deployer's access exist (deployments/k8s/README.md, "Backups"), so that merging this never breaks a deploy. The deployer may then
  update the CronJob by name and read the jobs, as for every other object (ADR 158).

## Consequences

- The recovery point is a day at most, which the maintainer's objective of 24 hours accepts; the recovery time it set, 4 hours, is
  the bound the quarterly exercise measures `restore.sh` against. A backup of every change (WAL archiving to the bucket, wal-g or
  pgBackRest, or a managed PostgreSQL with point-in-time recovery) is not needed for it; should the objective tighten, it changes the
  database's image or its host, not this decision's restore and check.
- The dump of a database of a few hundred megabytes takes seconds and holds the write lock of no one: `pg_dump` reads one
  consistent snapshot.
- Nothing is backed up until a person creates the bucket, the S3 user, the passphrases and the Secret, and turns the component on;
  the workflow says so every morning meanwhile.
- A restore was run end to end on a database of the application's 125 tables: dump, encrypted send (to a local remote standing
  for the bucket), restore into an empty database, claims released, check green; and refused into a database holding tables, with a
  wrong passphrase, and on a database with a staged entry and a night booked by no booking. The exercise on a real backup, timed,
  waits for the bucket.
