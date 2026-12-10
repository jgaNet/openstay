# 142. Running an operation on an approval is a mechanism of the shared kernel; the port, the adapter and the refusals stay each context's

Date: 2026-12-10. **Accepted**, by the maintainer, as part of the fixes of the review of 9 December 2026. Builds on ADR 100 (an engaging
operation runs on an approval) and ADR 119 (an approval is settled with the operation's outcome).

## Context

Five contexts run operations on an approval Accounts keeps: Booking, Payments, Listings, Messaging and Moderation. Each wrote its own
copy of the same mechanics: the shape of its `IApprovals` port, `SettleApproval.ts` (the outcome's refusal by name and status, the
settlement) and, in three of them, `RunOnApproval.ts` (use the approval, run the command, settle it). The copies differed by their
imports alone, and a change to the mechanics had to be made five times: the binding of an approval to its arguments (review of
9 December 2026) changed five ports, five adapters and three copies of `runOnApproval` in one commit.

What is each context's is not the mechanics. ADR 100 made each refusal the context's own (`ApprovalNotFound`, `ApprovalMismatch`… named
in its words), each port the asking side's (CTX-CONTRACTS) and each adapter the anti-corruption layer that translates Accounts' refusals
into the context's.

## Decision

- **The mechanics are the shared kernel's**: `src/SharedKernel/Application/Approvals.ts` says what an operation runs on
  (`ApprovalIntention`), what its outcome says of its approval (`ApprovalOutcome`), the shape a port answers (`ApprovalUses`), and the
  steps: `refusalOf`, `settleApproval`, `runOnApproval`. Every context that runs on an approval agrees on them, which is what the shared
  kernel is for (ARCH-TREES); they name no context.
- **Each context keeps its port**, `Application/Ports/IApprovals.ts`, as the shared shape under its own name and with its own words on
  what it is for; its adapter over Accounts (`Infrastructure/AccountsApprovals.ts`), which translates Accounts' refusals into its own;
  its refusals (`ApprovalExceptions.ts`); and its reaction to `ApprovalGranted`, which says which of its commands an approval runs.
- The per-context `SettleApproval.ts` and `RunOnApproval.ts` are removed.

## Consequences

- A change to how an operation runs on an approval is made once.
- A context that starts running on approvals writes a port, an adapter, its refusals and its reaction, and imports the steps.
- The shared kernel grows by one file, with no vocabulary of any context; a context that needs other steps still writes its own.
