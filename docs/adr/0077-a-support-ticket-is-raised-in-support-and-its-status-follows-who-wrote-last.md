# 77. A support ticket is raised in Support, and its status follows who wrote last

## Context

Request 74 (`conventions/storms/support.yaml`): when something is wrong that no screen fixes, an account opens a ticket with OpenStay and
writes in it until it is closed; the administrators write in it too. A ticket is a conversation with OpenStay, not a claim after a stay (ADR
74), but both are read by their account and the administrators, and both are answered by the people who keep them. The storm's one hot spot,
who may read, is decided as Support's rule: the ticket's account and the administrators, whom Accounts names through Support's port
`IAdministrators` (ADR 58). Support already exists and already receives the Accounts → Support link, so no context and no relationship is new.

## Decision

- A ticket is one aggregate of the Support context, beside the claim, and is raised by any signed-in account with its subject and its first
  message. Its id is born when it is raised. The aggregate is `Ticket`, and it is raised by the factory `raise`: the storm checker reads a
  factory named `open` as the claim's wherever a handler calls it, so the name is chosen for the checker's reading (`create` and `start` are
  taken by other aggregates the same way).
- The status follows the author of the last message. The account's message makes the ticket `open`, an administrator's `answered`, and a
  message on a closed ticket reopens it the same way. Closing sets `closed`; closing a closed ticket changes nothing and records nothing, so
  the handler answers it without saving.
- When an administrator is the ticket's own account, the writer is the account: its message makes the ticket `open`. Only an administrator who
  is not the account writes as an administrator, and makes the ticket `answered`.
- Its messages are kept as one JSON array on the ticket's row, saved with the row at one version (ADR 74's optimistic check). A message is
  kept in the order it was written, and a ticket is never read apart from its messages.
- Reading: a ticket is read by its account and by the administrators; to anyone else the command or query is refused with `NotFound`, and to a
  signed-out caller it is `401` as every route of the context answers it. The administrators' listing is `NotAllowed` to anyone else, and a status other than `open`, `answered` or `closed`
  is refused with `InvalidTicketStatus` after the administrator check, as the domain's value.
- Time is the clock's, passed in from the wiring (ADR 59). Answering or closing is not a decision, so no policy reaches the audit log (request 67).

## Consequences

- The Support module gains commands, queries and a repository; the Accounts port and the context map are unchanged.
- The storm checker reads the ticket's handlers through `Ticket.raise`, `Ticket.write` and `Ticket.close`; a behaviour named for a verb another
  aggregate already uses would be read as that aggregate's, so behaviour names in the context are checked against the checker's reading.
