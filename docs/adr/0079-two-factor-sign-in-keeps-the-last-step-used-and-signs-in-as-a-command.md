# 79. Two-factor sign-in keeps the last step used on the account, and signing in is a command that answers the account

Date: 2026-11-12. Feature 77 (two-factor sign-in). Accounts owns the decision; no new context and no new relationship between contexts.

## Context

An account may ask for a second proof at every sign-in: a time-based code (RFC 6238) from an authenticator app, or one of ten recovery
codes. A code is used once, for the account, to sign in, to confirm the secret or to turn the second proof off, and the code of an
earlier step is refused too. Two requests that send the same code at the same moment give one token.

## Decisions

- **The account keeps the last step used.** The Account aggregate holds the pending secret, and while two-factor sign-in is on, the
  secret, the last step a code was accepted at, and the recovery codes not yet spent. A code is accepted only for a step later than
  the last one, so one code and every earlier one are refused from then on. The aggregate decides it; the handler only supplies the
  inputs.
- **The second proof is saved with the version check.** Accepting a code changes the account, so the sign-in saves it at the version
  it was read at (CONC-OPTIMISTIC). Of two requests with the same code, the one that loses the race re-reads, finds the step used, and
  is refused. The token is issued once.
- **Signing in is a command anyone may send.** `SignIn` is anonymous (ADR 53) and returns the account it signs in and its session epoch,
  not a token. The transport issues the token. The reason is that an operation's record is readable by its id (ADR 27), so a result
  holding a token would keep a live credential in the Tracker. A wrong password is `401 { error, message }`; a missing or wrong second
  proof is `401 { twoFactorRequired: true }`, and no token either way. Past the deadline the answer is the operation, as any command's is.
- **Codes follow the machine's clock, not OpenStay's.** Request 77 says so, and it is the one place the rule of ADR 59 is set aside:
  a code is the one the authenticator app shows. The composition root passes `() => new Date()` as `machineClock`; the handlers take the
  current step from it and pass the step to the aggregate, which compares the codes of the steps around it. What is recorded (the
  events' instants) is still on OpenStay's clock.
- **Randomness and the HMAC are behind ports.** `ITwoFactorSecrets` proposes the secret (160 bits, base32) and the ten recovery codes;
  `ITwoFactorCodes` computes the code of a step for a secret. The domain cannot import the crypto library, and the aggregate only
  checks the shapes of what it is given and compares codes. The port's algorithm is checked against the RFC 6238 vectors.
- **Turning it off spends the recovery codes.** Turning it on again gives a new secret and ten new codes. Tokens are not touched: they
  were issued at the account's session epoch, which two-factor sign-in does not move (ADR 68).

## Consequences

- The recovery codes are kept as they are, in the account's row, until they are spent or the second proof is turned off. A stolen
  copy of the database would give them, and the password is still needed with them. A hash of each code, checked the way the password
  is, would close that; it is not done in this feature and is the first thing to change if the store is ever exposed.
- The sign-in is a command, so a sign-in is an operation with an id, and its outcome is readable by that id, as anonymous commands
  already are (ADR 27). The record holds the account and the session epoch, never the token.
- A future feature that needs a second proof for another action should use the same last-step rule on the aggregate that owns the
  account, not a second copy of it.
