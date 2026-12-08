# 128. A forgotten password is reset through a link sent by email

## Context

An account signs in with an email and a password; nothing let a person who forgot their password back in but an
administrator. On 8 December 2026 the owner asked for password recovery.

## Decision

- **A link, not a code.** Anyone may ask for a link with an email (`RequestPasswordReset`, `POST
  /accounts/password/reset-request`, answered 202 whoever asks). The account draws a random token through a port
  (`IPasswordResetTokens`, 32 random bytes in base64url: the source proposes, the account checks its shape), keeps it with the
  time it was asked for and its end, and records `PasswordResetRequested`. The email is a notice (ADR 127) sent to the
  account in its language, whatever its preferences, like every security notice: one button that opens the site's `reset/`
  page. A link is what a person expects of a site, and a token of 256 bits cannot be guessed, where a short code typed by
  hand would need its own count of tries.
- **Half an hour, once.** The link is good for 30 minutes and for one change: `ResetPassword` (`POST
  /accounts/password/reset`, anyone, with the account's id, the token and the new password) checks the token in constant
  time, refuses a wrong or used one (`InvalidPasswordResetLink`) and a late one (`PasswordResetLinkExpired`), and clears the
  token when the password is changed. A new link replaces the one before it; closing the account or changing its email
  clears it.
- **Nothing said about who has an account.** An unknown email, a closed or a suspended account succeeds like any other and
  sends nothing; only an email that is not one is refused (`InvalidEmailFormat`). The page says "if an account uses this
  email, a link was sent".
- **One link a minute.** A second request within a minute of the last succeeds and sends nothing, and keeps the link before it:
  a person who clicks twice gets one email, and the form cannot be used to flood a mailbox.
- **The token stays out of the servers' logs.** The link carries the account and the token in the page's fragment
  (`reset/#account=…&token=…`), which a browser never sends; the page posts them to the API and, once the password is changed,
  takes them out of the address bar.
- **A new password signs every session out.** The change moves the account's session epoch (ADR 68): every token
  issued before is refused, the browser's own included, and the page asks to sign in again. Two-factor authentication stays
  as it was: a reset proves the mailbox, not the second factor, so signing in still asks for it.
- **The account is told.** `PasswordReset` is published as `PasswordChanged`, and the account is emailed that its password
  was changed, when, that every session was signed out, and where to write if it was not them.

## Consequences

- The sign-in page links to the `reset/` page, in French and in English.
- `PasswordChanged` is the account's fact, not the reset's: a later change of password from the account's settings can
  publish it too, and the same notice is sent.
- The token is stored with the account (`password_reset_json`), not hashed: it lives half an hour and is good once, and
  whoever reads the table can already change the password hash.
