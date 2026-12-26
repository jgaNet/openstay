# 237. A companion is invited by email, with a temporary password

Date: 2026-12-26. **Accepted**, by the maintainer, who asked to invite with a temporary password and chose, in the storm
invite-a-companion: a member of a trip invites; the password goes by email with a link; it must be changed at the first sign-in;
it works for seven days; ten invitations per trip and per day; a new invitation, or « mot de passe oublié », gives another one.

## Context

A trip is joined through its invitation link (ADR 179), by someone who already has an account: the member copies the link and
sends it themselves, and a companion without an account signs up first, with a password they choose, then follows the link. Asking
a companion to sign up before they see the trip loses some of them. Akoste had no way to make an account for someone else, and
Trips and Accounts were related only by a port Trips owns, for the names it shows (ADR 179).

## Decision

- **Trips invites, by email.** `InviteCompanion` (`POST /trips/{id}/invitation/send`, `{ email }`) is a member's: the trip keeps
  when each invitation was sent and refuses the eleventh of a day, the trip's own day by Akoste's clock (`TooManyInvitations`),
  and a full trip (`TripFull`). It records `CompanionInvited`, which Trips publishes in its words: the invitation's id, the trip,
  its name, the address, who invited, and the trip's invitation link. The address is not kept by the trip: it is the invitee's,
  and Accounts is where an address belongs.
- **Accounts makes the account, with a temporary password.** A new relationship, Trips → Accounts by integration event, carries
  it (CTX-MAP-DECLARED). Accounts' anti-corruption handler finds the account of the address. With none, it makes one, a traveller,
  whose password is temporary: proposed by a port (`ITemporaryPasswords`, DOMAIN-NON-DETERMINISM), twelve characters a person can
  type, kept only as its hash, working for seven days from Akoste's one clock. An account still waiting with an unused temporary
  password is given a new one, and the old one stops working. An account that has its own password is given none. Either way
  Accounts announces `AccountInvited`, for Notifications to send, in the address's account language.
- **The temporary password opens nothing but its own replacement.** A sign-in with it is refused `PasswordChangeRequired`, and
  past its seven days `TemporaryPasswordExpired`; a wrong one is `SignInRefused`, as any wrong password. `ReplaceTemporaryPassword`
  (`POST /accounts/password/replace-temporary`, anyone, `{ email, temporaryPassword, password }`) sets the person's own password,
  verifies the email (the temporary password reached it), and the person then signs in. A password reset through « mot de passe
  oublié » (ADR 128) replaces it too.
- **Joining stays the invitation link.** The email carries the trip's invitation link (`/trips/join/#…`): once signed in, the
  invitee joins as anyone does (ADR 179). Nothing comes back from Accounts to Trips.

## Consequences

- The temporary password travels in the outbox and in the email, as the reset token does (ADR 128); the database keeps only its hash.
- Anyone a member names gets an email from Akoste: the limit of ten per trip and per day, and the sender's name in the email, are
  what keep it from being a way to send mail to strangers.
- An account made by an invitation and never opened stays, with no password of its own; it is closed as any account is.
