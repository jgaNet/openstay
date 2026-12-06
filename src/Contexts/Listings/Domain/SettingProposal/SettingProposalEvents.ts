import { DomainEvent } from '@Architecture/Domain';

/** The first listing proposed a wording no one had: it waits in the queue of the administrators (ADR 124). */
export class SettingProposalOpenedEvent extends DomainEvent<{
  proposalId: string;
  key: string;
  wording: string;
  family: string;
}> {}

/** An administrator accepted a proposal under a name, a family and two labels: it joins the list. */
export class SettingProposalAcceptedEvent extends DomainEvent<{
  proposalId: string;
  key: string;
  wording: string;
  name: string;
  family: string;
  labels: { fr: string; en: string };
  adminId: string;
  at: string;
}> {}

/** An administrator merged a proposal into a setting already on the list. */
export class SettingProposalMergedEvent extends DomainEvent<{
  proposalId: string;
  key: string;
  wording: string;
  into: string;
  adminId: string;
  at: string;
}> {}

/** An administrator refused a proposal, and said why. */
export class SettingProposalRefusedEvent extends DomainEvent<{
  proposalId: string;
  key: string;
  wording: string;
  reason: string;
  adminId: string;
  at: string;
}> {}
