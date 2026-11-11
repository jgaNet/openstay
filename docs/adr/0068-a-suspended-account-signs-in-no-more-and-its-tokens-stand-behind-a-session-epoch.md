# 68. A suspended account signs in no more, and each token stands behind the session epoch it was issued at

## Context

Request 66 (`conventions/storms/suspending-accounts.yaml`): an administrator suspends an account and reinstates it. A suspended account
can no longer sign in, and every token it was given before is refused on every server, at once. A reinstated account signs in again with
a new token, and the tokens it had before stay refused. Tokens are `<account id>.<HMAC>` (ADR 2): they carry no expiry and no table, so
nothing in a token can be revoked, and the server cannot tell an old token from a new one on the account it names.

## Decision

- **Accounts decides who may sign in, and keeps the suspension in the account.** The aggregate `Account` holds `suspended` and a
  `sessionEpoch`, both stored with the account (ADR 8). `suspend()` refuses a closed account, an account already suspended, and the
  administrator's own account; `reinstate()` refuses a closed account and one not suspended. Both move the epoch on, so the epoch counts
  each change of who may be signed in.
- **A token carries the epoch it was issued at.** It is `<account id>.<session epoch>.<HMAC of the two>`. The HMAC covers the epoch, so
  an epoch cannot be edited into a token. Verifying it proves the account and the epoch; it does not say the token still stands.
- **The account says whether the token still stands, on each request.** The bearer authenticator reads the account's row: a token stands
  only while the account is not suspended and its epoch is the one the token holds (`IAccountQueries.isCurrentSession`). A token at any
  other epoch, and every token of a suspended account, is refused as an anonymous caller, and a route that needs a signed-in account
  answers `401`. Since the state is in the database, every server refuses the same tokens.
- **Sign-in refuses a suspended account as it refuses a wrong password.** It answers the one `SignInRefused`, so that a suspended account
  learns nothing a wrong password would not tell.
- **Administrators are decided by Accounts from ADMIN_EMAILS (ADR 41).** `SuspendAccount` and `ReinstateAccount` are commands whose guard
  refuses anyone else at once (`403`, ADR 53). `GetAccount` answers an administrator the account's status, with its email unless closed,
  and refuses anyone else with `403`.
- **The fact is said to Booking in Accounts' own words.** `AccountSuspended` and `AccountReinstated` are domain events of the aggregate,
  translated by policies into the integration events of the same names in the shared kernel, with the account's id. Booking acts on them
  (cancelling the host's stays to come and keeping its listings out of search); Accounts does not know what Booking does with them.

## Consequences

- Tokens issued before this decision are of the old form, `<account id>.<HMAC>`, and no longer verify. Every signed-in person signs in
  once more after the deploy. The token key is unchanged, and so is the key's storage.
- Every authenticated request reads the account's row once, more than before. This is the price of revocation without a token table.
- A closed account keeps its session epoch and its tokens' behaviour, as before closing (ADR 52): closing does not revoke tokens in this feature.
