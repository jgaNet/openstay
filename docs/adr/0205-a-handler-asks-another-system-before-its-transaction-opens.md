# 205. A handler asks another system before its transaction opens

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F08 of the audit of 21
December 2026, beyond the payments: its PR 9) and asked for it: « Enchaîne sur la PR 9 ».

## Context

A command or a reaction runs in a transaction, and a write transaction holds the database's write lock (ADR 44, 123, 204): while it
waits on a system the application does not control, every write of every process waits with it. ADR 202 moved the payment's call
to the provider before its transaction; the audit named the other handlers that wait the same way:

- the five reactions of Distribution that tell a booking to the channel manager (ADR 151, 183);
- the geocoding of a listing's address (`LocateListing`);
- the photos fetched from an address someone else serves: a listing's (`AddListingPhotoFromUrl`, `ImportListingPhotos`) and a
  traveller's passport's (`SetPassportPhotoFromUrl`).

`SyncOutsideCalendars` and `NoticeDelivery` already asked before their transaction, each in its own way; PayBooking too.

## Decision

- **One hook, on the base handler.** `EventHandler`, and through it `CommandHandler`, has `ask(event, context)`: what the handler asks
  another system, run before the transaction opens — after the guard, for a command — and outside any. `execute()` reads the answer
  with `answerOf(event, context)`. A command that loses a race re-runs `execute()` on the same answer: the other system is asked
  once. A throw in `ask()` is a failed answer, and the operation fails with it. Called on its own, as a test calls it, `execute()`
  asks then.
- **`ask()` reads, then asks; `execute()` decides again.** `ask()` reads what it needs to know whether to ask — the listing and who
  acts on it, the connection and what it awaits — and asks only for a caller who may: ADR 157's rule, an address fetched for a caller
  who may add the photo and never for another, holds before the transaction as it did inside. `execute()` reads again in its
  transaction and decides on what it reads: the answer is an input the aggregate may refuse, never a decision.
- **What changed meanwhile is a conflict.** When what `execute()` reads now is not what was asked about — a listing that took no
  photo then, a connection whose room is mapped elsewhere since the channel manager was told — it answers a
  `ConcurrencyConflictException` and records nothing: a command's client reads it and tries again, a reaction's fact is tried again
  from the outbox and asks again.
- **A channel manager is told before the reaction's transaction, and what it answered noted in it** (`askTelling`, `toldAsAsked`).
  A booking given up still has its failures forgotten only once the reaction committed.
- **Unchanged:** the files kept in the object store (`keepPhoto`, `files.put`) stay in the transaction, as ADR 157 decided: a store
  that refuses records nothing. PayBooking keeps the hook it has (ADR 202); the other payment paths are the plan's C2.

## Consequences

- A slow channel manager, geocoder or address no longer holds the write lock: an independent write of another request commits while
  a command waits on it (`asking.spec.ts`, on PostgreSQL).
- A telling that succeeded and whose reaction then failed is told again when the fact is tried again, as it was before this change
  (a crash between the call and the commit did the same): the connection notes it once.
- The tests: the hook's own (`CommandHandler.spec`: asked before `begin`, once across a conflict, a refusal, a throw, nothing for a
  caller the guard refuses), and, for each handler, that the other system is asked while no transaction is open — the five tellings
  (`DistributionHandlers.spec`, with a connection changed meanwhile), the geocoding (`LocateListingCommandHandler.spec`), the
  photos (`AddListingPhotoFromUrl`, `ImportListingPhotos`, asked once across conflicts) and the passport's.
