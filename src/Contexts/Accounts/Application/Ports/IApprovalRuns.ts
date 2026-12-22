/**
 * Whether the operation an approval was used for ran (ADR 203): the operation's command records its run, under the approval's id,
 * in its own transaction with its writes, whichever context owns it. Read by the sweep that recovers an approval whose operation
 * stopped: a recorded run is executed, a missing one never committed.
 */
export interface IApprovalRuns {
  ran(approvalId: string): Promise<boolean>;
}
