# 203. An approval runs its operation once, is recovered when its operation stopped, and is the client's that asked

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (findings F06 and F07 of the audit of
21 December 2026, step D) and its storm `conventions/storms/approval-recovery.yaml`, answered its question 5 — « Oui utilise
oAuth » — and asked for it: « Enchaîne sur la PR 7 avec la vérification OAuth ».

## Context

An operation that engages a person runs on their approval (ADR 100, ADR 119) in three steps, each in a transaction of its own: the
approval is used, the operation's command runs, the approval is settled with its outcome. A process that stops between two of them
leaves the approval used and never settled (F06), in one of two states nothing told apart:

- **(a)** stopped before the command committed: the operation never ran, and every later use answered `ApprovalAlreadyUsed` until the
  approval expired, a day at most — the person's yes was lost;
- **(b)** stopped after it committed: the operation ran, and the approval said "executing" until it expired, its answer never given.

A double run was impossible (the approval is used once, under its version), and so was any recovery. Separately, `use()` checked the
account and not the client: another client of the same account that knew an approval's id could run the operation a first client
asked the person for (F07).

## Decision

- **A command runs once under its run key.** The base `CommandHandler` offers `runKey(event)`, null by default: with a key, the run
  is recorded in the inbox (`ran:<command>`, the key) inside the command's own transaction, with its writes, before `execute()` — the
  building block that already makes the reactions idempotent (ADR 24). A second run under the key finds the record and changes nothing,
  answering success with no answer; a run that fails or rolls back records nothing; a conflict's retry records it again. Every
  command that runs on an approval (25 of them, in six contexts) gives the approval's id as its key, and a test of the tree refuses one
  that uses an approval without it.
- **An approval used past a lease may be used again.** `APPROVAL_RUN_LEASE_MS`, five minutes, far beyond any command and the
  provider's timeouts: within it a second use is refused as before (`ApprovalAlreadyUsed`), past it the approval is used again, and
  the run key is what keeps the operation from running twice. The person's "try again" (`retry`) then works on a stalled approval.
- **A sweep recovers what stopped.** `RecoverStalledApprovals`, in Accounts, on the leader's timer with the other sweeps (ADR 182):
  the approvals used before the lease and never settled, a hundred at a time. A recorded run (read through the port `IApprovalRuns`,
  over the inbox) is settled executed, with no answer — the answer was lost with the process; no recorded run is given back and
  announced again (`ApprovalRetried`, which every owning context already hears as a grant), so the operation runs once; an expired one
  is given back to nobody. No new event and no new table.
- **An approval is the client's that asked.** `use()` takes the client the operation runs for, a required parameter in every port
  and at every call: an approval asked by a client is refused to another client of the same account (`NotYourApproval`, which the
  asking context answers as its `ApprovalNotFound`: another client learns nothing of it); the person, calling with no client, uses
  their own whoever asked. The grant's reaction already runs the operation as the client that asked, and is unchanged.

## Consequences

- A person's yes is no longer lost to a crash: within five minutes and a tick of the sweep, the operation runs, or its approval says
  it ran. An assistant waiting on it (`wait_for_approval`) reads `executed` with no answer in case (b), and reads the thing itself.
- A command on an approval re-run after it committed answers success with no answer rather than its first answer; the approval was
  executed by the first run, so only the sweep and a retry meet it.
- The inbox holds a row per approval that ran, as it holds one per reaction delivered; nothing deletes either yet.
- The tests: the run key, in `CommandHandler.spec`; the lease and the recovery, in `Approval.spec` (F06's characterization is an
  ordinary test now); the two crashes, the expiry and the lease in the database, in `RecoverStalledApprovalsCommandHandler.spec`;
  another client refused, in `Approval.spec` and over MCP in `mcp.e2e.spec`; every approval command keyed, in `approvalRuns.spec`.
