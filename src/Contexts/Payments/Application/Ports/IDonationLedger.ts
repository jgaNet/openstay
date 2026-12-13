/** One movement of a donation the provider confirmed, as the day's reconciliation reads it (feature 80). Money in positive, out negative. */
export interface DonationLedgerEntry {
  fact: string;
  at: string;
  type: 'charge' | 'fee';
  /** The reference the provider was sent: `donation:<donationId>`, or `monthly-donation:<id>` for a month of a pledge (ADR 139). */
  reference: string;
  amount: number;
}

/** Port Ouvert's donations' ledger: the lines a donation's confirmed money makes, written in the transaction that confirmed it (feature 80). */
export interface IDonationLedger {
  record(entries: DonationLedgerEntry[]): Promise<void>;
}
