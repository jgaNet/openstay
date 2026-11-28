/**
 * The provider's events already applied, by their id: each webhook changes things once (ADR 29). It is written in the
 * transaction that applies the event, so an event is recorded if and only if its change is.
 */
export interface IProviderEvents {
  has(eventId: string): Promise<boolean>;
  record(eventId: string): Promise<void>;
}
