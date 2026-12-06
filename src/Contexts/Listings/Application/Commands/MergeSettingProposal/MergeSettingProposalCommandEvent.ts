import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a proposed setting to be merged into a setting of the list (ADR 124), by an administrator. `approvalId` is the administrator's approval of this
 * very decision (ADR 100, ADR 117), which a channel that requires one sends and the handler uses once.
 */
export class MergeSettingProposalCommandEvent extends CommandEvent<{
  proposalId: string;
  into: string;
  approvalId?: string;
}> {}
