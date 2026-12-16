import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in host applies a proposal of bank details they made: the details are set from what the proposal carries. A channel
 * that requires the person's approval (ADR 100) sends the approval's id; without one, the host's current password is sent (ADR 156).
 */
export class ApplyBankDetailsProposalCommandEvent extends CommandEvent<{
  proposalId: string;
  approvalId?: string;
  password?: string;
}> {}
