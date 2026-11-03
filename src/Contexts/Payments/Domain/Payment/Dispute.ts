/** How a dispute the traveller's bank opened on a paid payment ends: the provider says it was won or lost (feature 39). */
export type DisputeOutcome = 'won' | 'lost';

/**
 * A dispute the provider opened on a paid payment (feature 39): its id at the provider, the disputed amount in cents, and its outcome once
 * the provider closes it; null while it is open. A payment holds every dispute it had, oldest first.
 */
export interface Dispute {
  providerDisputeId: string;
  amount: number;
  outcome: DisputeOutcome | null;
}
