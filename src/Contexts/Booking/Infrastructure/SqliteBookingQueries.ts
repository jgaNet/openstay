import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { statusAt } from '@Contexts/Booking/Domain/Booking/Booking';
import {
  BookingConditionsView,
  BookingHistoryEntry,
  BookingHistoryStatus,
  BookingHistoryView,
  BookingView,
} from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { HouseRules, QuoteLine, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { BookingRow, conditionsOf } from './SqliteBookings';

/** The bookings' read models, read from the table the bookings are written to. Created by SqliteBookings. */
export class SqliteBookingQueries implements IBookingQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findView(id: string): Promise<BookingView | null> {
    const row = this.database.connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as
      BookingRow | undefined;
    return row ? toView(row) : null;
  }

  /**
   * The history as stored, with one more entry when a request ran out and nobody has recorded it yet: the sweep records
   * the expiry later, but the booking reads as expired from its moment (ADR 8), so its history says so from that moment too.
   */
  async findHistory(id: string): Promise<BookingHistoryView | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    if (!row) return null;

    const rows = connection
      .prepare('SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY rowid ASC')
      .all(id) as { status: BookingHistoryStatus; by_account: string | null; at: string }[];
    const entries: BookingHistoryEntry[] = rows.map(entry => ({
      status: entry.status,
      by: entry.by_account,
      at: entry.at,
    }));
    if (row.status === 'requested' && statusAt(row.status, row.expires_at, new Date()) === 'expired') {
      entries.push({ status: 'expired', by: null, at: row.expires_at as string });
    }
    return { travellerId: row.traveller_id, hostId: row.host_id, entries };
  }

  /** The conditions as stored, every version oldest first, each with its total. A version is never changed once stored (ADR 28). */
  async findConditions(id: string): Promise<BookingConditionsView | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    if (!row) return null;

    return {
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      versions: conditionsOf(this.database, id).map(version => ({ ...version, total: totalOf(version.lines) })),
    };
  }

  async findByTraveller(travellerId: string): Promise<BookingView[]> {
    return this.list('traveller_id', travellerId);
  }

  async findByListing(listingId: string): Promise<BookingView[]> {
    return this.list('listing_id', listingId);
  }

  /**
   * A stay shares a night with the range when it starts before the range ends and ends after the range starts: its
   * nights are from check-in up to the night before check-out, the range's from `from` up to the night before `to`.
   */
  async findByHostInRange(hostId: string, from: string, to: string): Promise<BookingView[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM bookings WHERE host_id = ? AND check_in < ? AND check_out > ?
         ORDER BY check_in ASC, listing_id ASC, id ASC`,
      )
      .all(hostId, to, from) as BookingRow[];
    return rows.map(row => toView(row));
  }

  /** The most recently made first; two made at one instant, the one stored later first. */
  private list(column: 'traveller_id' | 'listing_id', value: string): BookingView[] {
    const rows = this.database.connection
      .prepare(`SELECT * FROM bookings WHERE ${column} = ? ORDER BY made_at DESC, rowid DESC`)
      .all(value) as BookingRow[];
    return rows.map(row => toView(row));
  }
}

/** The view reads the status at the moment it is read: a request past its time reads as expired. */
function toView(row: BookingRow, at: Date = new Date()): BookingView {
  const lines = JSON.parse(row.lines_json) as QuoteLine[];
  const status = statusAt(row.status, row.expires_at, at);
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines,
    total: totalOf(lines),
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    status,
    ...(status === 'requested' && row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(status === 'cancelled' && row.cancelled_by && row.cancelled_at && row.refundable !== null
      ? {
          cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
          refund: { amount: row.refundable, status: 'owed' as const },
        }
      : {}),
  };
}
