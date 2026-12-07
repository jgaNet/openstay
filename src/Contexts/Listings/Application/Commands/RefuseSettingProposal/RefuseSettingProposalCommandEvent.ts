import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a proposed setting to be refused, with the reason the host reads (ADR 124), by an administrator. `approvalId` is the administrator's approval of this
 * very decision (ADR 100, ADR 117), which a channel that requires one sends and the handler uses once.
 */
export class RefuseSettingProposalCommandEvent extends CommandEvent<{
  proposalId: string;
  reason: string;
  approvalId?: string;
}> {}
