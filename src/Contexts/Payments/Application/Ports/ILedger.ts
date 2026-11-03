import { StatementLineType } from '@Contexts/Payments/Application/ReadModel/StatementReadModel';

/**
 * One movement of money written to the ledger by a fact the provider confirmed (feature 35). `at` is when the provider said it happened,
 * and `eventId` is the provider's event that said it: with the type, it names the line once, so a word applied twice writes it once.
 */
export interface LedgerEntry {
  hostId: string;
  bookingId: string;
  type: StatementLineType;
  amount: number;
  at: string;
  eventId: string;
}

/**
 * The tourist tax one paid stay collected for its city (feature 38). It is the city's money, not the host's, so it is kept apart from the
 * statement's lines. `checkIn` is the first night of the stay: the month the tax is collected in.
 */
export interface TouristTaxLine {
  hostId: string;
  bookingId: string;
  city: string;
  checkIn: string;
  amount: number;
}

/**
 * The ledger's writes, made in the transaction that applies the provider's word, so a line is on the ledger exactly when the fact is
 * stored (ADR 39). Only the lines a fact makes are written; nothing else is kept.
 */
export interface ILedger {
  record(entries: LedgerEntry[]): Promise<void>;
  /** The tourist tax a paid stay collected, once per booking (feature 38). */
  recordTouristTax(lines: TouristTaxLine[]): Promise<void>;
}
