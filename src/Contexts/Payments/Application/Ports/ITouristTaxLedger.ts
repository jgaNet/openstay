/**
 * One line of the tourist tax ledger, written from one fact the provider confirmed: the tax a payment collected (`tax:<payment>`, positive),
 * or the tax a refund gave back (`tax-refund:<refund>`, negative). `city` and `checkIn` are the booking's, so the ledger reads by city and
 * by the month the booking checks in (docs/adr/0040-tourist-tax-collected.md).
 */
export interface TouristTaxLine {
  id: string;
  hostId: string;
  bookingId: string;
  city: string;
  checkIn: string;
  /** In cents: tax collected is positive, tax given back negative. */
  amount: number;
}

/** What Payments writes to the tourist tax ledger, in the transaction of the reaction that writes it (docs/adr/0040). */
export interface ITouristTaxLedger {
  record(line: TouristTaxLine): Promise<void>;
}
