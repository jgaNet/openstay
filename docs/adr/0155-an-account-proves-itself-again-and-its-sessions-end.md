# 155. An account proves itself again to change what protects it, its sessions end with it, and an administrator is a verified address

## Context

A security audit of the Accounts context (December 2026) found that a signed-in token was enough to take an account: changing
its email or turning two-factor sign-in off asked for nothing more, a session never ended (a token did not expire, and nothing
but a suspension or a new password moved the epoch on), and an administrator acting as an account (ADR 125) could do what only
the person may do. It found that ADMIN_EMAILS made an administrator of whoever held a listed address, verified or not, so that
signing up under an address listed before its owner did gave the administration away; and that the operations of every account
were read by whoever's token said `ADMIN`, a role nothing issues. It found too that the codes sent to an email were not counted
by account, so a new code reset the count of wrong ones; that a reset link's token was stored as it is sent; that an approval
could wait for months; that adding a member told a stranger whether an address had an account; and that a sign-in past five
failures was held for a quarter of an hour, which a stranger's five guesses imposed on the person.

## Decision

- **An administrator is a listed, verified address.** Who is an administrator stays Accounts' decision (ADR 41): an account whose
  address is in ADMIN_EMAILS, verified, open and not suspended (`isAdministrator`, `findAdministratorIds`). A sign-up or a change
  of email to a listed address is refused (`AdministratorEmailReserved`): a new administrator signs up and verifies first, and
  the address is listed after. Tracker reads the operations of every account for an administrator only, and asks Accounts who one
  is through a port of its own, `IAdministrators`, answered from Accounts' read model: a new relationship Accounts → Tracker
  (customer-supplier, owned port), declared in the context map. A role in the token proves nothing.
- **Proving it again.** Changing the email asks for the current password and, with two-factor sign-in on, a code or a recovery
  code; turning two-factor sign-in off asks for the password and a code. The handler checks the password against the hash; the
  aggregate decides. A wrong password or code given to change the email, to confirm a secret or to turn it off is counted by
  account, and five within a quarter of an hour refuse every proof, even right, until the first is a quarter of an hour old
  (`WrongPassword`, `WrongTwoFactorCode`, `TooManyWrongProofs`). A counted refusal is saved before it is answered, as a wrong
  email code is (`KeptRefusal`).
- **The codes sent to an email are counted by account.** A new code is sent a minute after the last one at the soonest
  (`EmailCodeAskedTooSoon`) and ten a day at most (`TooManyEmailCodes`); twenty wrong codes in a day, whatever the code, lock the
  verification until the next day (UTC), even with the right code (`EmailVerificationLocked`). The five wrong codes that spend
  a code (request 76) stay.
- **Sessions end.** A token carries the second it was issued at and is refused thirty days after, on the machine's clock, as a
  two-factor code's step is (ADR 79): CLOCK_OFFSET_DAYS moves the business's now, and signs nobody out. Tokens issued before this
  decision carry no issue time and are refused: everyone signs in again once, on deployment. A new email, two-factor sign-in
  turned on or off, a closing and the person's word (`POST /accounts/me/sessions/end`, `EndSessions`, from the account page's
  "sign out everywhere") move the session epoch on, beside a suspension, a reinstatement and a new password (ADR 68, ADR 128).
  The commands that end the caller's own session with the others are answered at once, so that the outcome is not read later
  with a token already refused: a change of email, and turning two-factor sign-in on or off, answer the caller's new token
  (`{ token }`, `{ recoveryCodes, token }`); closing the account and ending every session answer 200 with no body. A closed
  account's token is refused at once. The tokens are signed with `ACCOUNT_TOKEN_KEY` (32 bytes or more, hexadecimal) when it is
  set, kept out of the database; otherwise with the key the database keeps, as before.
- **The old address is told.** A change of email records `EmailChanged` with the address it left; Accounts publishes
  `EmailChangedIntegrationEvent`, and Notifications sends that address a security notice (`email-changed`, French and English,
  the new address shown in part), which cannot be turned off.
- **What only the person may do.** `refuseDelegated` refuses an administrator acting as the account too (`NotWhileActingAs`):
  changing the email, turning two-factor sign-in on or off, ending the sessions, closing, revoking an access or a link, and
  granting, refusing or retrying an approval. An acting session ends with its administrator's standing: one suspended, closed or
  no longer an administrator is refused at the next request (`ActingSessionEnded`).
- **Smaller things.** A reset link's token is kept as its SHA-256 only; a link kept before is forgotten as it is read, and its
  account asks for a new one. An approval expires a day after it is asked for at the latest, whatever the asker says. Adding a
  member asks the organisation whether the caller is its owner before the address is looked up. Past five failed sign-ins in a
  quarter of an hour, a sign-in waits a delay that doubles with each failure (thirty seconds, then a minute, …, never more than
  the window), instead of a quarter of an hour at once; it is counted in the database, for every instance (ADR 159).

## Consequences

- On deployment every token is refused once: each person signs in again. Before deploying, each address of ADMIN_EMAILS must have
  an open account that verified it, or its administrator verifies it first.
- A client that changes the email, or turns two-factor sign-in on or off, keeps the token it is answered; any other device signs
  in again. The site's account page does so, and offers "sign out everywhere".
- The reset link's token still travels in the event and the notice that send it, as it must reach the person; it is no longer kept.
- The tokens' key is set in the deployment's secrets (`deployments/k8s/README.md`); changing it signs everyone out.
- The sign-in delay holds across instances and restarts: the failures are kept in the database (ADR 159).
- Amends ADR 41 (who is an administrator), ADR 68 (when the epoch moves on), request 76 (the codes sent to an email), ADR 104 (what only the
  person may do), ADR 125 (acting sessions) and ADR 128 (the reset link).
