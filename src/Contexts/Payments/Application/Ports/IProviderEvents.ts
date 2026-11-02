/**
 * The provider's webhook events OpenStay has applied, by the event's own id. A webhook the provider sends again, with the
 * same id, is one already heard: it changes nothing. The record is made in the transaction that applies the event, so a
 * crash rolls back both or neither (docs/adr/0031-webhooks-as-they-come.md).
 */
export interface IProviderEvents {
  /**
   * Records the event as applied, in the caller's transaction. Answers true when it was new, false when it was recorded
   * before, in which case the caller changes nothing.
   */
  recordOnce(eventId: string, type: string): Promise<boolean>;
}
