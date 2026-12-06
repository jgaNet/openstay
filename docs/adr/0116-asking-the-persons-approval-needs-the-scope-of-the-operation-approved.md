# 116. Asking the person's approval needs the scope of the operation approved, not `profile:write`

Date: 2026-12-06. Supersedes ADR 110 for `request_approval`; amends ADR 113 (the scopes the link asks for).

## Context

ADR 110 put `request_approval` under `profile:write`, a scope of its own, so that an agent lent `payment:write` would not need
`booking:write` to ask for an approval. On 6 December 2026, creating the listing of Châtelaillon-Plage through Claude.ai's
connector, the publication stopped at `request_approval`: refused `InsufficientScope`, the connector's token carrying
`accommodation:write` but not `profile:write`. The person had already lent the agent what publishing needs; the extra scope
only added a step-up, and the client did not take it.

## Decision

- **`request_approval` is held to the scopes of the operation it asks the approval for.** Its fragment says so as data,
  `security.scopes_of: operation`: the transport reads the operation the call names, finds its fragment, and holds the token
  to that fragment's scopes (`accommodation:write` for `PublishListing`, `booking:write` for `BookStay`, `payment:write` for
  `RefundBooking`). An agent that may run an operation may ask the person to approve it, and nothing more.
- **An operation that does not run on an approval is refused by name** before anything is published: `InvalidInput` (400),
  listing the operations that do. An approval nothing can use is not asked for.
- **The fragment's `scopes` lists every scope the call may be held to**, the union of the approvable operations' scopes, so
  that `_meta.securitySchemes` says the truth; the check refuses a list that differs from that union.
- **`profile:write` stays published** (the resource metadata, the Auth0 API) for a later act on the account, as ADR 110
  foresaw, but no tool names it today, and the plugin's link no longer asks for it: it asks the five `:read` scopes.

## Consequences

- A client that holds a part's `:write` asks for and uses approvals of that part with no further consent; the person still
  grants each approval on OpenStay's page, which is the guard ADR 100 relies on, not the scope.
- An agent lent `payment:write` alone still cannot ask for the approval of a booking: the reason ADR 110 was written holds.
- Tokens that carry `profile:write` keep working; it is no longer needed.

## When to revisit

If a tool other than `request_approval` comes to serve another operation, or if an approval comes to cover several operations
at once, the scope of the operation served is no longer one fragment's.
