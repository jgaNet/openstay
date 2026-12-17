# The MCP transport (ADR 99, ADR 105)

A second inbound adapter beside Fastify, built by the same composition root from the same modules: one tool per
fragment under [`exposure/`](../../../exposure) (ADR 101) whose operation [`operations.ts`](operations.ts) knows,
resources over the same operations, and a prompt that sequences tools and decides nothing. It is served two ways,
from one catalogue:

```bash
DATABASE_URL=postgresql://… yarn start:mcp     # the server over STDIO, anonymous; logs on standard error
yarn start                                     # the API, and the server over Streamable HTTP at POST /mcp (ADR 105)
```

A Claude Desktop or Claude Code client runs the first command as the server; a remote client speaks to `/mcp` with a
token of the authorization server (ADR 103). The catalogue either reads is the list of fragments, in their file order,
the same at every start.

- **Over HTTP, stateless** ([`http.ts`](http.ts)): `POST /mcp` takes one JSON-RPC message and answers JSON; each request
  builds a transport and the server over the application for the caller its token names, serves it and lets both go,
  so any instance serves any request and a client that disconnected asks again (the quote, the hold, the operation it
  follows by its id are in the domain). `GET` and `DELETE` answer 405: no stream is opened, no session kept. Before the
  SDK sees a request: the `Origin` is held to `WEB_ORIGINS` (403 otherwise); a token that proves nothing is a 401 with
  `WWW-Authenticate: Bearer resource_metadata="…", error="invalid_token"`, never served as anonymous; the token a plugin directory
  verifies the host with is served at `/.well-known/openai-apps-challenge` (`OPENAI_APPS_CHALLENGE`, ADR 113); a client the
  account revoked is the 401 `AccessRevoked` of the authentication hook (ADR 104). An anonymous request is served the
  public tools and refused the others with `AuthenticationRequired` carrying `resource_metadata`. The request's
  `x-trace-id` is the call's trace when it sends one. The body is Fastify's JSON, under its default limit (1 MB).

- **A tool is an operation.** A query runs the handler the Module lists; a command is published on the bus and
  waited for (`awaitOperation()`), and the tool answers the result read as the caller reads it (the quote itself).
  The answer is projected through the route's response schema, so a tool answers the shape REST answers.
- **A tool says who may call it as data** (ADR 113): its `_meta` is read from its fragment — `securitySchemes` (`noauth`
  for a tool anyone may call, `oauth2` with the scopes for a signed-in caller's), `openai/profile` on the one read of the
  account (`profile: true` in its fragment), the short texts a client shows while it runs and once it ran, and the
  operation, context, risk and approval under `akoste/…`. The description is the fragment's alone, in the person's
  words; `exposure.spec.ts` refuses one that names a decision, a level or a scope. A refusal for want of a caller or a
  scope also carries `_meta["mcp/www_authenticate"]`, the challenge (metadata URL, `insufficient_scope`, the scopes
  wanted) a directory's client opens its sign-in or its step-up on; none over STDIO, which names no metadata.
- **A refusal is structured**: `{ error, message, status }`, `error` the name of the rule that refused (the same name
  the operation's record carries), `status` the HTTP status the same refusal has over REST. `InvalidInput` (400) for a
  shape the input schema refuses, `AuthenticationRequired` (401) for a signed-in operation called by an anonymous
  session, before anything is published; `UnknownTool` (404); `OperationPending` with the `operationId` when a
  command has not ended within the deadline.
- **The session's caller** comes from outside (`session.auth`): nobody over STDIO in phase 1; over the remote transport
  (ADR 105), the account a token of the authorization server names (ADR 103). The tools do not change.
- **An agent's session** (`session.agent`: the client's id, the token's scopes, the client's name when it gave one) is held
  to the delegation (ADR 104): a call to a tool whose fragment names a scope the token lacks is refused by name,
  `InsufficientScope` (403) with the `scope` wanted, before anything is published; every other call is noted on the
  account's delegation through Accounts' `UseAgentAccess` command, run as the caller — the first call grants it, and one
  the account revoked is refused by name, `AccessRevoked` (401), on every call, without a cache. The audit line names the
  client beside the caller, and so does the call's `ExecutionContext` (`auth.clientId`, `auth.clientName`, ADR 111): an approval an
  agent asks for records which client asked, and the person reads it.
- **An administrator acting as an account** (ADR 125, [`actingOperations.ts`](actingOperations.ts)): `find_account_by_email`,
  `start_acting_as` and `stop_acting_as` (under `moderation:write`), `get_acting_session` (under `moderation:read`); the handlers
  decide who is an administrator. While the administrator's session is open, the transport runs their calls as the account: it
  asks Accounts for the caller's open session at each call (`GetActingSession`, as the caller) and builds the call's context with
  the account as its subject, the administrator as `auth.actingAdministratorId` and the client of ADR 111 kept; the audit line
  names the account (`actingAs`). An operation marked `asAdministrator` in the table (starting, stopping and reading the session,
  and asking for, reading and waiting for an approval) keeps running as the administrator. A session opened over HTTP with an
  acting session's own token is the account's already. Over MCP a session starts on the administrator's approval (ADR 158):
  `find_account_by_email` answers the digest it is asked with, and granting starts it (Accounts' `RunApprovedActingHandler`). An
  agent (a delegated token) acts through the session only when it was started on an approval that same client asked for; a
  session the administrator opened elsewhere, or another assistant's, leaves its calls the administrator's own.
- **An engaging operation runs on an approval** (ADR 100): a fragment at L3 or L4 says `approval: required`, and the check
  holds it to a command that takes one (`approvable` in the table); a call without `approvalId` is refused by name
  (`ApprovalRequired`, 403) before anything is published. The agent asks for the approval with `request_approval` (Accounts'
  `RequestApproval`, under the scope of the operation it names, ADR 116; the quote's `digest` and `validUntil` copied from `create_booking_quote`), hands the person the
  `approveUrl` it is answered, and calls `confirm_booking` once they granted on Akoste's page; the handler decides the rest
  (`ApprovalNotGranted`, `ApprovalExpired`, `ApprovalAlreadyUsed`, `ApprovalMismatch`), and the tool answers the booking.
  `cancel_booking` and `publish_listing` run the same way, each bound to the thing as it is (the booking and what cancelling
  it now refunds, the listing's terms), which `get_accommodation_details` and the booking's read answer as `digest`;
  `refund_booking` (L4) runs on the intention `preview_refund` prepares — the amount, and what is refundable of the payment now.
- **The host's journey over a listing** ([`listingOperations.ts`](listingOperations.ts)): the commands of Listings and Pricing a
  host sends about a listing, each the REST route's body with the listing's id beside it, answering the listing as the host reads
  it afterwards; `archive_listing` on an approval, as `publish_listing`. The table's helpers are in [`table.ts`](table.ts).
- **The host's journey around their bookings** ([`hostOperations.ts`](hostOperations.ts)): the calendar of a listing, the
  bookings a host reads and decides on (`accept_booking_request` on an approval, bound to the booking's digest as the host
  reads it), and the conversations with travellers.
- **The host's journey around their money, reviews and account** ([`moneyOperations.ts`](moneyOperations.ts)): the payment
  of a booking read with its digest (`get_booking_payment`), `declare_paid_directly` and `confirm_transfer` on an approval bound
  to it, the payout account and schedule, the reads of payouts, earnings, statement, tourist tax and bank details; the reviews
  and claims a host answers; the reads of the account. Setting the bank details (`set_bank_details`, L4) runs on a stored intention:
  `propose_bank_details` keeps the proposal Payments validated, the approval page reads it in clear by its id, and the handler sets
  the details from what was stored.
- **The traveller's journey** ([`travellerOperations.ts`](travellerOperations.ts)): the nights held while deciding and released,
  the traveller's holds, quotes, bookings, favourites and receipts, the instructions of a direct transfer, the review of a stay and
  the claim opened on one, each answering what the traveller reads afterwards; the rules a review follows are anyone's.
  `change_booking_dates` (L3) runs on the intention `preview_date_change` prepares — the stay the booking would become, priced as
  the command prices it (the same rehearsal, run without saving), what it costs now, and the digest an approval binds to. Paying
  itself runs on the person's approval too (`pay_booking`, L4, bound to the payment's digest, ADR 112): the tool starts the payment
  and answers the provider's page, where the person pays; a transfer to the host stays the person's, at their bank.
- **The organiser's journey over an experience, and the traveller's search** ([`experienceOperations.ts`](experienceOperations.ts),
  the experience-catalog storm): the commands of Experiences an organiser sends about an experience, each the REST route's body
  with the experience's id beside it, answering the experience as the organiser reads it afterwards; its occurrences and photos,
  answering what the command answers; its checklist, the organiser's own, its page (with the `digest` an approval binds to) and
  `search_experiences` around a point and on dates; Moderation's `report_experience`. `publish_experience`, `archive_experience`
  and an administrator's `reinstate_experience` run on an approval, as a listing's do, and Experiences runs them when the person
  grants (its own reaction to Accounts' ApprovalGranted).
- **The package a directory installs** is [`plugins/akoste`](../../../plugins/akoste/README.md) (ADR 114): the manifest,
  the skills, the MCP configuration; [`plugin.spec.ts`](plugin.spec.ts) holds it to the catalogue (every tool a skill or a review
  case names exists, the engaging ones with `request_approval`, the scopes at the link those of ADR 113), and the published
  contract `tools.json` equal to the catalogue ([`catalogue.ts`](catalogue.ts), `yarn plugin:catalogue --write`).
- **Logs**: every call is logged with its trace, tool, caller, client, outcome and duration; never its arguments, never a
  token. Standard output is the protocol's, so the STDIO entry logs on standard error (`StderrLogger`).

Specification and SDK: `@modelcontextprotocol/sdk` 1.32.2, whose latest protocol version is `2025-11-25`; the
2026-07-28 revision is not in the SDK yet (checked on 27 November 2026). Tests: [`exposure.spec.ts`](exposure.spec.ts)
holds the fragments to the table, the scopes to the levels and to the list Akoste publishes; [`mcp.e2e.spec.ts`](mcp.e2e.spec.ts)
holds each tool to its REST answer (parity), its schema, the contract's refusals and the delegation, through the SDK's client
over an in-memory transport.
