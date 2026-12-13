/**
 * Keeps every payment at the provider that failed, at the moment Port Ouvert learned of it (feature 99). `fact` is the provider's id of the
 * payment that failed, so a webhook that comes twice counts the payment once. Written in the transaction that makes the payment due again.
 */
export interface IPaymentFailures {
  record(failure: { fact: string; at: string }): Promise<void>;
}
