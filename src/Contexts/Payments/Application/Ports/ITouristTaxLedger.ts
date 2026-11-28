/**
 * The tourist tax a paid booking carries, as the ledger takes it down (ADR 42): one row per payment, written with the change that
 * confirms the money. `refunded` is the part of the tax the provider has confirmed refunded, tax first, so it never exceeds `tax`.
 * `collected` is false for a payment that lapsed before the money came in: it was never collected, so it is never counted.
 */
export interface TouristTaxEntry {
  paymentId: string;
  bookingId: string;
  hostId: string;
  city: string;
  checkIn: string;
  tax: number;
  refunded: number;
  collected: boolean;
}

/** Writes the tourist tax ledger, in the transaction of the change that confirmed the money (ADR 42, ADR 29). */
export interface ITouristTaxLedger {
  record(entry: TouristTaxEntry): Promise<void>;
}
