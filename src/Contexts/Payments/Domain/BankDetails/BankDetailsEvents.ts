import { DomainEvent } from '@Architecture/Domain';

/**
 * A host set the bank details they are paid on directly (ADR 72). `ibanChanged` is false when only the holder differs. When the IBAN
 * changed, `changeId` names this change (born here, so that the host is told of it once, ADR 156), `ibanEnding` is the new IBAN's
 * last four characters, the most the notice to the host says of it, and `at` is when it changed, an ISO instant.
 */
export class BankDetailsSetEvent extends DomainEvent<{
  bankDetailsId: string;
  hostId: string;
  ibanChanged: boolean;
  changeId: string;
  ibanEnding: string;
  at: string;
}> {}

/** A host proposed bank details, to be set once the person approves them on Akoste's page (ADR 100). */
export class BankDetailsProposedEvent extends DomainEvent<{ proposalId: string; hostId: string }> {}

/** A proposal was applied: the host's bank details are now the ones it carried (ADR 100). */
export class BankDetailsProposalAppliedEvent extends DomainEvent<{ proposalId: string; hostId: string }> {}
