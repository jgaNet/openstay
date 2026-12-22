/**
 * A request to the provider with no certain answer (ADR 206): sent under `key`, first at `firstSentAt`, last at `lastSentAt`, `attempts`
 * times; `outcome` is what the last attempt left — `sending` (no answer recorded: the process stopped), `ambiguous` (a timeout, a 5xx)
 * or `held`. `held` says it is no longer sent on its own: past 23 hours, the provider forgets the key.
 */
export interface ProviderRequestInFlightView {
  key: string;
  method: string;
  path: string;
  firstSentAt: string;
  lastSentAt: string;
  attempts: number;
  outcome: 'sending' | 'ambiguous' | 'held';
  held: boolean;
}
