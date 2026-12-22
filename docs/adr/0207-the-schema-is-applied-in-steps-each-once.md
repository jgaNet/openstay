# 207. The schema is applied in steps, each once

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F13 of the audit of
21 December 2026, its PR 11) and chose, for a migration that loses data, to run it only where the deployment allows it
(« Sur autorisation »), and to apply the migrations at the process's start, as before (« Au démarrage »).

## Context

Each adapter declared its tables (`declare(schema, ddl)`), and every process that does background work ran all of it at its start,
in one transaction under the write lock (ADR 44): 78 declarations, 474 statements, with no record of what had run. Most were
`CREATE … IF NOT EXISTS`, which change nothing the second time. Some 30 changed what exists, and ran again at every start:
- columns made optional (`DROP NOT NULL`) or required (`SET NOT NULL`);
- indexes and a constraint dropped;
- rows rewritten (`UPDATE`, the calendars' `http` links among them);
- rows copied from one table to another (the histories, the moderation cases, the prices, the tourist taxes).

They were written to change nothing the second time, and nothing but care kept them so; nothing kept a later one from dropping a
column. Every start held the write lock while it ran them, and `ALTER TABLE … ADD COLUMN IF NOT EXISTS` takes its table's strongest
lock even when the column is there: a process starting beside one that serves made the other wait.

## Decision

The schema is a list of steps, kept in the order the adapters give them, applied once each and recorded in
`architecture.schema_steps`:

- **A declaration** (`declare(schema, ddl)`, as before) says what must exist, and only adds:
  - what it may hold: `CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, a seed row inserted `ON CONFLICT`;
  - what it may not hold, refused at the start as a programming error: anything that drops, renames, empties, deletes, rewrites or
    copies rows, tightens a column or changes its type;
  - it is recorded by its schema and the checksum of its text: it runs once, and again, whole, when its text changes, so it stays
    idempotent.
- **A migration** (`migration(id, schema, sql)`) changes what exists:
  - its id is the day it was written and what it does (`2026-12-16-outside-calendars-https`);
  - it runs once and is never edited once merged: the checksum of its text is recorded, and a process whose migration differs from
    the one applied under its id refuses to start. A change to it is a new migration.
- **A destructive migration** loses data or breaks the version still running: a table, a column or a schema dropped, a rename, a
  truncation, a deletion, a type changed.
  - It says so (`{ destructive: true }`); one that does not is refused at the start.
  - It runs only at a start where `ALLOW_DESTRUCTIVE_MIGRATIONS=true`, set for the one deployment that follows a backup.
  - Elsewhere it is withheld: the process starts without it and logs that it is waiting.
  - A change that removes something is made in two deployments: expand (add, write both shapes), then contract (the destructive
    migration), once no version running reads the old shape (`deployments/k8s/README.md`, *Schema migrations*).
- **A start that finds every step applied takes no lock and runs no DDL:** it reads `schema_steps` and goes on. Otherwise it takes the
  write lock, reads the record again, and applies what is missing in one transaction, as before; two processes starting together
  apply each step once.
- **The statements that ran at every start became migrations**, dated by the day they entered the code, unchanged, each after the
  declaration it follows:
  - Accounts: the accounts and the terms; the approvals' `executed_at`;
  - Regulations: the tourist tax rules;
  - Moderation: the reports and the cases by subject;
  - Listings: the house rules and the suspensions, a listing without a price, the history, the photos owed their rewrite;
  - Pricing: the prices copied from the listings;
  - Distribution: the hotel codes and the property's indexes;
  - Booking: the history, the conditions, the calendars' `https` links;
  - Notifications: the notices of every kind.

  On a database that ran them already each changes nothing, as at every start before; it is then recorded and never runs again.
- **Where the migrations run is unchanged:** a process that does background work applies them at its start; the STDIO entry finds
  them applied (ADR 158). The readiness probe (`/health/ready`) answers once the start, the migrations included, is done (ADR 200).

## Consequences

- No statement that changes what exists runs twice, and a migration merged is the migration applied.
- A later contract step cannot drop data unannounced: the start refuses an undeclared one, and withholds a declared one until a
  person allows it after a backup.
- A rolling deployment (plan step 16) can start a process beside one serving without making its writes wait for DDL.
- A backfill that ran at every start ran for the rows made since, too; it runs once now. Each of them copies what existed before its
  feature, and the code writes the new shape itself since, so nothing relied on the replay.
- The order of the steps is the order the adapters keep them, not the order of their ids: a migration follows the declaration it
  needs, in the same constructor.
- The tests: `migrations.spec.ts`, on PostgreSQL:
  - each step applied once, nothing at the next start;
  - no lock at a start with nothing to do, while another process holds the write lock;
  - a changed declaration run again; a changed migration refused;
  - a destructive one withheld, then applied when allowed;
  - two processes starting together;
  - what a declaration and a migration may hold.
