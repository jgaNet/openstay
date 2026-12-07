import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a proposed setting to be accepted under a name, a family and its labels in French and in English: it joins the list (ADR 124), by an administrator. `approvalId` is the administrator's approval of this
 * very decision (ADR 100, ADR 117), which a channel that requires one sends and the handler uses once.
 */
export class AcceptSettingProposalCommandEvent extends CommandEvent<{
  proposalId: string;
  name: string;
  family: string;
  labels: { fr: string; en: string };
  approvalId?: string;
}> {}
