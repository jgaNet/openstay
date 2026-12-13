/**
 * Keeps each booking the host declared paid directly, with the amount and the moment the declaration (or the confirmed transfer) was made
 * by Port Ouvert's clock (feature 83, ADR 84). Written once per booking: a declaration already made keeps its first moment.
 */
export interface IDirectPaymentLedger {
  record(bookingId: string, amount: number, at: string): Promise<void>;
}
