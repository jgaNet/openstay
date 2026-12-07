# 124. An administrator may act as any account, for an hour, with a reason: the account is told, every act is recorded as the administrator's

## Context

On 6 December 2026 the example listings of the site needed their settings (ADR 122), and nobody but their host could give them:
an administrator could decide on a report or a verification (ADR 117), but not change a listing, a booking or an account that was
not theirs. The owner decided on 7 December 2026 that an administrator should be able to take control of anything when needed,
and how: by acting as an account; with nothing forbidden once acting; the account told by email each time; and three guards, the
administrator's two-factor authentication, a reason, and an hour.

## Decision

- **An administrator acts as an account, not beside it.** `StartActingAs` (an administrator named by ADMIN_EMAILS, whose account has
  two-factor authentication on, a reason of 10 to 500 characters, the account to act as) opens an acting session of an hour and
  answers a session token for that account. With it, the administrator is the account: every route, every tool and every rule
  answers as it answers the account, on the site and over MCP, and nothing is forbidden. `EndActingAs` closes the session
  earlier; past its hour, it is closed. One session per administrator at a time. An administrator does not act as another
  administrator (`CannotActAsAnAdministrator`): the guard is the person, and taking control of another administrator is taking
  their guard.
- **The token names the administrator.** The session token carries the account as its subject and the administrator as its
  actor, with the session's id; the transport checks at each request that the session is still open, and refuses a closed one
  with 401 (`ActingSessionEnded`). The execution context names the administrator beside the subject
  (`auth.actingAdministratorId`), so that every operation's record says who really acted; the rules decide as for the account,
  and see nothing else. Over MCP, where a client keeps the token it signed in with, the administrator's calls run as the account
  for as long as their session is open, and `stop_acting_as` ends it.
- **The account is told, the act is recorded.** Starting a session publishes `AdministratorActingStarted` (the account, the
  reason, when it starts and ends): Notifications emails the account, in its language, that an administrator of OpenStay acts on
  it, until when and why. Starting and ending each publish `AdministratorDecided` (`acting-started`, `acting-ended`, the reason as
  the note), which Backoffice writes to its audit log (ADR 70). The administrator's name is not sent to the account: OpenStay
  acts, as for its other decisions.
- **Finding the account.** An administrator finds an account by its email (`GET /admin/accounts?email=`), the account's id
  being what a session is opened on.

## Consequences

- Nothing is forbidden while acting, the owner's choice: an administrator may change an account's password, its email, its
  two-factor authentication, its bank details, pay, refund and read and send its messages. The email and the audit log are the
  account's protection; an administrator who needs to act on a password, a bank account or the messages should say so in the
  reason.
- An administrator without two-factor authentication cannot act as anyone: the guard is required, not offered.
- The site shows, on every page, that the administrator acts as an account, until when, and a way to stop.
