import { DomainEvent } from '@Architecture/Domain';

/** A host set the bank details they are paid on directly (ADR 72). `ibanChanged` is false when only the holder differs. */
export class BankDetailsSetEvent extends DomainEvent<{
  bankDetailsId: string;
  hostId: string;
  ibanChanged: boolean;
}> {}

/** A host proposed bank details, to be set once the person approves them on Port Ouvert's page (ADR 100). */
export class BankDetailsProposedEvent extends DomainEvent<{ proposalId: string; hostId: string }> {}

/** A proposal was applied: the host's bank details are now the ones it carried (ADR 100). */
export class BankDetailsProposalAppliedEvent extends DomainEvent<{ proposalId: string; hostId: string }> {}
