import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  BankDetailsView,
  PaymentInstructionsSource,
} from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsQueries';

type InstructionsRow = {
  booking_id: string;
  traveller_id: string;
  listing_id: string | null;
  status: string;
  lapsed: number;
  cancelled: number;
  iban: string | null;
  holder: string | null;
  iban_changed_at: string | null;
};

/** The bank details as read models, over the table the repository keeps (PostgresBankDetails) and the payments' own. */
export class PostgresBankDetailsQueries implements IBankDetailsQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findViewByHost(hostId: string): Promise<BankDetailsView | null> {
    const row = await this.database.get<{ iban: string; holder: string; iban_changed_at: string }>(
      'SELECT iban, holder, iban_changed_at FROM bank_details WHERE host_id = ?',
      hostId,
    );
    return row ? { iban: row.iban, holder: row.holder, changedAt: row.iban_changed_at } : null;
  }

  async findInstructionsSource(bookingId: string): Promise<PaymentInstructionsSource | null> {
    const row = await this.database.get<InstructionsRow>(
      `SELECT p.booking_id, p.traveller_id, p.listing_id, p.status, p.lapsed, p.cancelled, b.iban, b.holder, b.iban_changed_at
         FROM payments p LEFT JOIN bank_details b ON b.host_id = p.host_id
        WHERE p.booking_id = ?`,
      bookingId,
    );
    if (!row) return null;

    return {
      bookingId: row.booking_id,
      travellerId: row.traveller_id,
      listingId: row.listing_id,
      // A booking whose payment is due is confirmed unless it lapsed or was cancelled; nothing under way, paid or declared (ADR 72).
      payable: row.status === 'due' && row.lapsed === 0 && row.cancelled === 0,
      details:
        row.iban !== null && row.holder !== null && row.iban_changed_at !== null
          ? { iban: row.iban, holder: row.holder, changedAt: row.iban_changed_at }
          : null,
    };
  }
}
