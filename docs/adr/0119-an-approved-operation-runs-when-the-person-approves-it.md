# 119. An approved operation runs when the person approves it: Accounts announces the grant, the context that owns the operation runs it with the arguments the approval carries, and settles the approval with its outcome

## Context

ADR 100 made an engaging operation run on an approval: the assistant asks for it (`request_approval`), the person grants it on
OpenStay's page, and the assistant then calls the operation's tool again with the `approvalId`. On 6 December 2026 two
`ArchiveListing` approvals were granted on their page and both listings stayed drafts until the host noticed and the assistant
called `archive_listing`: a person who presses "I approve" believes it is done, and nothing was. The owner's specification of
the same day ("exécution d'une opération après approbation") asks that the operation run at the approval, that the page show
its real outcome, that the assistant's call become a read of that outcome, and that the assistant be able to read or wait for
an approval's state. The owner decided its open points the same day: every approved operation runs at the approval; a
booking's approval books and the payment stays a step of its own; no email on a failure, for now.

## Decision

- **An approval carries the operation's arguments.** `RequestApproval` takes, beside the operation, the intention's id, its
  digest and an expiry, the `arguments` the operation is to be run with (the amount and reason of a refund, the new dates of a
  change, the note of a decision), stored on the approval and shown on its page. The digest still binds the intention as its
  context computes it; the arguments are bound by being the approval's own, read by the person before they grant.
- **Granting announces it.** Accounts publishes the integration event `ApprovalGranted` (the approval's id, the account, the
  client that asked, the operation, the intention's id and the arguments). The context that owns the operation reacts: it runs
  its own command, with the approval, as the account would (the account as the caller, the client of ADR 111 named), and the
  command uses the approval through the port `IApprovals` it already owns (ADR 100), so the operation runs once, whoever calls
  first. Accounts knows no operation; each context knows only its own: Listings (publish, archive, verify, refuse a
  verification, reinstate), Booking (book, cancel, change the dates, accept a request), Payments (pay, refund, declare paid
  directly, confirm a transfer, apply a bank details proposal), Moderation (dismiss or uphold a report). Accounts → Payments and
  Accounts → Moderation are two relationships the map gains; Accounts → Listings and Accounts → Booking carry `ApprovalGranted`
  beside `AccountClosed`.
- **The outcome settles the approval, through the same port.** `IApprovals` gains `settle`: the reaction says the operation was
  executed (with its result: the command's answer) or failed (with the rule's name and its status), and Accounts records it
  (`ApprovalExecuted`, `ApprovalFailed`). A refusal by a rule gives the approval back (ADR 100's give-back): it is failed, not
  consumed, and may be tried again, by the page (`RetryApproval`, which announces the grant again) or by the assistant's call,
  while the digest stands and the approval has not expired. A failure that is not a rule's (the reaction itself failing) leaves
  the approval granted, and the relay delivers the grant again (EVENT-AFTER-COMMIT).
- **An approval's states** are `pending` (asked), `granted`, `executed`, `failed`, `refused` (the person said no on the page,
  `RefuseApproval`, for good) and `expired`, read by `GET /accounts/me/approvals/{id}` with the dates of each step, the result
  when executed and the error when failed; the result is kept as long as the approval.
- **The assistant's call reads the outcome.** A tool called with an `approvalId` whose approval is executed answers the result
  already produced, as many times as it is called; one whose approval is being executed waits for it; one whose approval is
  granted and not yet executed runs it, once. Two transport tools read the state: `get_approval`, at once, and
  `wait_for_approval`, which holds the call open until the state leaves `pending` or `granted`, or a timeout passes, and then
  answers as `get_approval` does. Both answer the caller's own approvals only, to any client acting for the account: reading
  one's own approval needs no scope beyond being signed in. The server's instructions say to hand the link over before waiting.
- **A booking's approval books.** `BookStay` runs at the approval and makes the booking from the quote; paying it is another
  operation with an approval of its own (`PayBooking`), whose execution starts the payment, and the page then sends the person
  to the provider's page (ADR 112).

## Consequences

- The page of ADR 100 shows the outcome, never "approval recorded": the operation's result in the person's words, or the rule
  that refused it with a "try again" when it may be tried again, and a "No" beside "I approve".
- The read model's statuses change words: `requested` becomes `pending`, `used` becomes `executed`; the site and the tools read
  the new words.
- What an approval was granted for runs even if the conversation that asked for it is closed.
- An email on a failure after the fact is a later decision.
