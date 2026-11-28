# 78. An email is verified with a code the account keeps, and its wrong codes are counted

Date: 2026-11-12. Feature 76 (email verification). Accounts owns the decision; Notifications owns the notice.

## Context

An account asks for a code, the code is sent to its address by the notice service, and the account gives it back to verify the
address. Five wrong codes spend the code, the code expires after `EMAIL_CODE_TTL_SECONDS` (900 when not set), and an account that
changes its email is unverified until it verifies the new one.

## Decisions

- **Accounts makes and keeps the code.** The Account aggregate holds the code, the id of the request it belongs to, the instant it
  stops being valid, and the wrong codes given to it. Identity is the domain's: the request's id is made in the aggregate, once per
  request. The randomness is not the domain's: `IEmailVerificationCodes.propose()` proposes six digits from the operating system's
  randomness, and the aggregate checks their shape and keeps them (the source proposes, the domain disposes).
- **Time is the clock's.** The aggregate takes `at` as a parameter and never reads the machine's time; the handlers take it from the
  clock the composition root gives (`CLOCK_OFFSET_DAYS` applies). The same change makes the other time reads of Accounts take it from
  the clock too: a suspension and a reinstatement take their instant as a parameter, and closing and exporting read the clock.
- **Notifications sends the code, always.** Accounts publishes the integration event `EmailVerificationRequested`
  (SharedKernel) from the domain event its aggregate records, durable in the same transaction (the outbox). Its `id` is the request's
  id, so the notice can be built on it and a redelivered event sends no second notice. It is not a preference: a security notice
  cannot be turned off (feature 75).
- **A wrong code is refused and counted.** A refused command rolls its transaction back, so a count moved by a refusal would be lost.
  `VerifyEmailCommandHandler` therefore saves the account with the count, and only then reports the refusal: its `handle()` marks the
  operation as refused (ERROR, named `WrongEmailCode`) once the save has committed. The other refusals (expired, spent, none asked
  for, closed) change nothing and are refused as any command is. This is a deviation from the usual shape of a handler, kept to one
  handler and named here so that it is not copied.
- **The fifth wrong code spends the code.** Two wrong codes sent at the same moment both count: the save is at the account's version,
  so the second writer re-reads and counts again (CONC-OPTIMISTIC).
- **A changed email is unverified, and so is a code asked for before it.** Changing to the address the account already has changes
  nothing, so a verified email stays verified. Closing an account clears its verification as well.

## Consequences

- The code is kept as it is, in the account's row and in the outbox entry of the event that carries it, until the code is spent or
  replaced. It is six digits, valid for minutes, and five wrong tries spend it; that bounds what a stored code can be used for, and a
  hash would not help against the outbox, which must hold the code to send it.
- A refusal that keeps a count has a different shape from every other refusal. A future feature that counts refusals of another kind
  should follow `VerifyEmailCommandHandler`, not add a second way.
- The relationship Accounts → Notifications is declared in the context map, carried by `EmailVerificationRequested`.
