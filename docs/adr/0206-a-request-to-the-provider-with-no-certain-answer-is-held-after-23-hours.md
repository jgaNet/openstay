# 206. A request to the provider with no certain answer is held after 23 hours

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (findings F08 and F09 of the audit of
21 December 2026, step C3, its PR 10) and chose, for a request still uncertain after 23 hours, to hold it and show it to the
administrators rather than look it up at the provider: « Bloquer et signaler ».

## Context

Every request that moves money at the provider carries an idempotency key (ADR 31, 32, 34), and since ADR 199 an answer that leaves
unknown what the provider did — no answer, a timeout, a 5xx, an answer that cannot be read — is asked again under the same key,
never a new one: the provider answers it with what it did. The sweeps (refunds, payouts, deposits) ask again on every tick; a
command asks again when its caller does. That holds while the provider keeps the key: Stripe keeps one for 24 hours. A request still
uncertain past them — the provider down for a day, a sweep paused, a process that stopped between the send and its answer and a
command nobody asked for again — would be sent under a key Stripe no longer knows, and could refund, pay out or hold a second time.
Nothing recorded which keys were sent, when, or what they were answered.

## Decision

- **A journal of the requests sent under a key** (`provider_requests`, in the Payments schema): the Stripe client notes each one
  before it sends it (`sending`) and what it was answered after (`answered`: succeeded, refused, unreachable or ambiguous), on a
  connection of its own, committed at once (`autonomous()`): a request that reached the provider stays known even when the command
  around it rolls back. A request the client never saw answered stays `sending`.
- **Held after 23 hours.** A request whose last outcome is uncertain (`sending` or `ambiguous`) and that was first sent more than 23
  hours ago is not sent again: the client answers it as ambiguous (`PaymentProviderUnavailable`, outcome `ambiguous`), which every
  caller already treats as "try again later", and the journal marks it `held`. A request with a certain answer is never held: what
  it did is known, and the domain decides. The 23 hours are counted on the database's time, the real time the provider counts its
  24 in, not on the application's clock, which a demo moves (CLOCK_OFFSET_DAYS).
- **Shown and released by an administrator.** `GET /admin/provider-requests` lists the uncertain requests, the oldest first, and
  says which are held; an administrator who saw at the provider that a held one did nothing releases it
  (`POST /admin/provider-requests/{key}/release`, `ReleaseProviderRequest`): its next send starts its 23 hours again, under the same
  key. A request that is not held is refused (`ProviderRequestNotHeld`); the release is in the audit log (AdministratorDecided,
  `provider-request-released`). An effect the provider did make reaches Akoste by its webhook, as before, and the owed request is
  then no longer asked.
- **Not decided here:** looking a request up at the provider by its metadata, automatically, past 23 hours (one search per kind of
  request, and a wrong match moves money); recording a request with its parameters in the transaction that decides it (the plan's
  C2, for the paths other than PayBooking).

## Consequences

- No request is ever sent under a key the provider may have forgotten while what it did under it is unknown.
- A held request waits for a person: rare (it takes a day of uncertainty under one key), and visible in one list.
- A key held blocks what asks under it until it is released: a payment a traveller retries days after an ambiguous answer, as much
  as a sweep's refund. That is the price of never moving money twice.
- The journal grows by one row per key sent; nothing prunes it yet.
- The tests: the journal on PostgreSQL (`PostgresProviderRequests.spec`: sent again for 23 hours, then held; a send never answered
  held; a certain answer never held; kept through a rollback; released and sent again; a release that lost a race refused), the
  client (`StripePaymentProvider.spec`: each keyed request noted with its answer, nothing sent under a held key), the aggregate, the
  handlers, and the routes over HTTP (`provider-requests.routes.e2e.spec`).
