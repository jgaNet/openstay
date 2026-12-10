# 100. An engaging operation runs on an approval bound to its intention

Date: 2026-11-27. **Implemented**; proposed for the maintainer; the brief's §5.2 and §9 (Prepare / Approve / Execute), decided
before any code. Depends on ADR 99 for the transport; the delegation of scopes to an agent is a decision of its own
(the brief's §10), taken with phase 2.

## Context

A booking, a cancellation, a refund, a publication must never be done on an AI agent's decision alone. The brief asks a
three-step protocol: an intention is prepared (what, for whom, at what price, under which conditions, until when), the
person approves it through a channel OpenStay controls, and the execution verifies identity, permissions, the approval,
its expiry, the integrity of the parameters, the real availability and the absence of a double execution. A
`confirmed: true` sent by the model proves nothing; a change of price or of conditions must void an earlier approval.

Most of the intention exists. A **quote** (`QuoteStay`, Booking) is identified, carries the listing, the dates, the
guests, the total line by line, the cancellation policy, the terms version, and is valid until `validUntil` (thirty
minutes); a **hold** keeps the nights; `BookStay` takes a `quoteId` and an `idempotencyKey`, and refuses an expired
quote, nights taken since, a changed price. What does not exist is the approval: nothing records that the person,
and not the agent, agreed to this quote at this total, and nothing a handler can verify.

## Decision

- **The intention is the thing the operation already prepares.** For a booking, the quote (plus the hold); for a
  cancellation, a refund request or a publication, a prepared intention of the same shape where none exists yet
  (identifier, operation, normalised parameters, the account, the consequences in figures, the applicable
  conditions, an expiry taken from the one clock). No new "intent" object stands in front of an operation that already
  has one.
- **An approval is a fact of Accounts**: `Approval { id, accountId, operation, intentionId, digest, grantedAt,
  expiresAt, usedAt }`, where `digest` is a hash of the intention's binding content (the total, the currency, the
  dates, the guests, the policy, the terms version, the listing) computed by the context that owns the intention and
  answered with it. Accounts owns the approval because it is the identity's consent; it knows nothing of what a quote
  is beyond the digest it was handed.
- **An approval is given through a channel OpenStay controls, never through a tool parameter.** The agent's tool
  (`prepare_booking`) answers the intention and an approval request (`approvalId`, a URL of OpenStay's, the digest in
  clear so that the client can show what will be approved); the person opens the page, signed in to OpenStay, reads
  the intention as OpenStay renders it, and approves (`GrantApproval`, a command of Accounts, L3/L4 by the brief's
  table). Where the MCP revision in force offers an out-of-band elicitation that opens a URL in the person's browser,
  the transport uses it to hand the URL over; the approval still happens on OpenStay's page, under OpenStay's session.
- **The engaging handler verifies the approval as it verifies the caller.** `BookStay` (and later `CancelBooking`,
  `RefundBooking`, `PublishListing`) takes an optional `approvalId`; when the command arrives from a channel that
  requires one (MCP, by its exposure data of ADR 101), the handler asks Accounts through a port Booking owns
  (`IApprovals.use(approvalId, accountId, operation, digest, now)`), which answers once: valid and now used, or a
  named refusal — `ApprovalNotFound`, `ApprovalExpired`, `ApprovalAlreadyUsed`, `ApprovalMismatch` (the digest the
  intention has now is not the one approved: the price or the conditions changed). The refusal is the operation's,
  under its name, like any other. From the web interface, where the person acts under their own session, no approval
  is required: the channel says so, not the handler.
- **Everything else is already decided and stays:** the identity (the caller at the transport), the permissions (the
  aggregate), the real availability (`NightsAlreadyTaken`, the hold), the double execution (`idempotencyKey`; this
  decision adds one to the other engaging commands, as `BookStay` has), and the one clock for every expiry.

## Consequences

- The agent never holds a proof it could forge: the approval is granted on OpenStay's page, bound to a digest the agent
  cannot change without the handler noticing, used once, expiring with the intention.
- A price change between the quote and the booking is already a refusal; with the digest it is also an approval voided
  by construction, which is what the brief asks.
- Two new refusals per engaging operation at most, named in the rule register once it exists, and one port
  (`IApprovals`) owned by each context that has an engaging operation, answered by an adapter over Accounts' read
  model, as the other cross-context questions are.
- A cost: a page to build (the approval page), a redirect flow to test on each client, and a latency in the journey
  that the brief accepts by design.

## When to revisit

- When the MCP specification carries a signed, user-bound approval of its own that a resource server can verify
  without a page: then the page becomes one channel of approval among two, and the digest stays.
- When the web interface wants the same protection against a compromised session: the channel flag moves from "MCP
  requires an approval" to "every channel requires one above L3", with no change to the handler.
- When an engaging operation appears whose intention has no natural digest (a free-text message to a host): the
  approval then binds the normalised parameters themselves, and this record says how.
