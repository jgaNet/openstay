import { Clock } from '@SharedKernel/Application/Clock';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { statusAt } from '@Contexts/Booking/Domain/Booking/Booking';
import {
  BookingArrivalView,
  BookingConditionsView,
  BookingHistoryEntry,
  BookingHistoryStatus,
  BookingHistoryView,
  BookingView,
  MonthlyBookingSource,
} from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { BookingSource } from '@Contexts/Booking/Domain/Booking/BookingSource';
import { BookingSourcesYear } from '@Contexts/Booking/Domain/Booking/BookingSourcesYear';
import { IBookingQueries, StayNightsView } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { HouseRules, QuoteLine, QuoteNight, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { BookingRow, conditionsOf } from './PostgresBookings';
import { openAccountLock } from './AccountsOpenAccounts';

/** The nights from one check-in day to one check-out day, both written YYYY-MM-DD: the nights a stay takes (ADR 93). */
function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
}

/** The bookings' read models, read from the table the bookings are written to. Created by PostgresBookings. */
export class PostgresBookingQueries implements IBookingQueries {
  /** `clock` is Akoste's now, which says whether a request is past its time (ADR 59). */
  constructor(
    private readonly database: PostgresDatabase,
    private readonly clock: Clock,
  ) {}

  async findView(id: string): Promise<BookingView | null> {
    const row = await this.database.get<BookingRow>('SELECT * FROM bookings WHERE id = ?', id);
    return row ? toView(row, this.clock()) : null;
  }

  async findArrival(id: string): Promise<BookingArrivalView | null> {
    const row = await this.database.get<BookingRow>('SELECT * FROM bookings WHERE id = ?', id);
    if (!row) return null;
    return {
      bookingId: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      status: statusAt(row.status, row.expires_at, this.clock()),
      checkIn: row.check_in,
      checkInFrom: (JSON.parse(row.house_rules_json) as HouseRules).checkInFrom,
      // A free stay owes nothing: it is settled as a paid one is (the free-hosting storm).
      paid: row.paid_at !== null || row.owes_nothing,
      arrival: row.arrival_how && row.arrival_at ? { how: row.arrival_how, at: row.arrival_at } : null,
    };
  }

  async countMadeBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      'SELECT COUNT(*) AS n FROM bookings WHERE made_at >= ? AND made_at < ?',
      from,
      to,
    );
    return row ? Number(row.n) : 0;
  }

  async countConfirmedBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      "SELECT COUNT(DISTINCT booking_id) AS n FROM booking_history WHERE status = 'confirmed' AND at >= ? AND at < ?",
      from,
      to,
    );
    return row ? Number(row.n) : 0;
  }

  async stayNightsCheckingInBetween(from: string, to: string): Promise<StayNightsView[]> {
    const rows = await this.database.all<BookingRow>(
      'SELECT * FROM bookings WHERE check_in >= ? AND check_in <= ? ORDER BY check_in, id',
      from,
      to,
    );
    return rows.map(row => ({
      bookingId: row.id,
      listingId: row.listing_id,
      hostId: row.host_id,
      currency: row.currency,
      checkIn: row.check_in,
      nights: nightsBetween(row.check_in, row.check_out),
    }));
  }

  async findSourcesByMonth(hostId: string, year: BookingSourcesYear): Promise<MonthlyBookingSource[]> {
    const rows = await this.database.all<{ check_in: string; check_out: string; source: string }>(
      `SELECT check_in, check_out, source FROM bookings
        WHERE host_id = ? AND status = 'confirmed' AND check_in >= ? AND check_in < ?`,
      hostId,
      year.firstDay,
      year.nextYearsFirstDay,
    );
    const byMonthAndSource = new Map<string, MonthlyBookingSource>();
    for (const row of rows) {
      const month = row.check_in.slice(0, 7);
      const source = BookingSource.fromStored(row.source).value;
      const key = `${month} ${source}`;
      const entry = byMonthAndSource.get(key) ?? { month, source, bookings: 0, nights: 0 };
      entry.bookings += 1;
      entry.nights += nightsBetween(row.check_in, row.check_out);
      byMonthAndSource.set(key, entry);
    }
    // By month, then in the order the sources are listed.
    return [...byMonthAndSource.values()].sort(
      (a, b) =>
        a.month.localeCompare(b.month) || BookingSource.ALL.indexOf(a.source) - BookingSource.ALL.indexOf(b.source),
    );
  }

  /**
   * The history as stored, with one more entry when a request ran out and nobody has recorded it yet: the sweep records
   * the expiry later, but the booking reads as expired from its moment (ADR 8), so its history says so from that moment too.
   */
  async findHistory(id: string): Promise<BookingHistoryView | null> {
    const row = await this.database.get<BookingRow>('SELECT * FROM bookings WHERE id = ?', id);
    if (!row) return null;

    const rows = await this.database.all<{ status: BookingHistoryStatus; by_account: string | null; at: string }>(
      'SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq ASC',
      id,
    );
    const entries: BookingHistoryEntry[] = rows.map(entry => ({
      status: entry.status,
      by: entry.by_account,
      at: entry.at,
    }));
    if (row.status === 'requested' && statusAt(row.status, row.expires_at, this.clock()) === 'expired') {
      entries.push({ status: 'expired', by: null, at: row.expires_at as string });
    }
    return { travellerId: row.traveller_id, hostId: row.host_id, entries };
  }

  /** The conditions as stored, every version oldest first, each with its total. A version is never changed once stored (ADR 28). */
  async findConditions(id: string): Promise<BookingConditionsView | null> {
    const row = await this.database.get<BookingRow>('SELECT * FROM bookings WHERE id = ?', id);
    if (!row) return null;

    const versions = await conditionsOf(this.database, id);
    return {
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      versions: versions.map(version => ({ ...version, total: totalOf(version.lines), currency: row.currency })),
    };
  }

  async findTravellerIds(): Promise<string[]> {
    const rows = await this.database.all<{ traveller_id: string }>(
      'SELECT DISTINCT traveller_id FROM bookings ORDER BY traveller_id',
    );
    return rows.map(each => each.traveller_id);
  }

  async findByTraveller(travellerId: string): Promise<BookingView[]> {
    return this.list('traveller_id', travellerId);
  }

  async findByListing(listingId: string): Promise<BookingView[]> {
    return this.list('listing_id', listingId);
  }

  /**
   * A stay to come, as traveller or as host (ADR 52): confirmed, or requested and not yet expired, with a check-out after the
   * day of `at`. The check-out is a day (YYYY-MM-DD), so it compares as text with the day of `at`.
   */
  async hasStayToCome(accountId: string, at: Date): Promise<boolean> {
    // Read under the account's lock, the one a booking takes to read the account open (ADR 224): a closing that asks this waits for a
    // booking being made for the account, and finds it.
    await this.database.lock(openAccountLock(accountId));
    const row = await this.database.get<{ found: number }>(
      `SELECT 1 AS found FROM bookings
        WHERE (traveller_id = ? OR host_id = ?)
          AND (status = 'confirmed' OR (status = 'requested' AND expires_at > ?))
          AND check_out > ?
        LIMIT 1`,
      accountId,
      accountId,
      at.toISOString(),
      at.toISOString().slice(0, 10),
    );
    return Boolean(row);
  }

  /**
   * Whether a booking of the traveller for the listing has a payment `paid` or `declared` (feature 53, ADR 55), whatever the booking's
   * status now. Read from the payments Payments keeps by booking, the way Booking shows a booking's payment. A free stay confirmed owes
   * nothing, and counts as paid (the free-hosting storm).
   */
  async hasPaidStay(travellerId: string, listingId: string): Promise<boolean> {
    const row = await this.database.get<{ found: number }>(
      `SELECT 1 AS found FROM payments p JOIN bookings b ON b.id = p.booking_id
        WHERE b.traveller_id = ? AND b.listing_id = ? AND p.status IN ('paid', 'declared')
       UNION ALL
       SELECT 1 AS found FROM bookings b
        WHERE b.traveller_id = ? AND b.listing_id = ? AND b.owes_nothing AND b.status = 'confirmed'
        LIMIT 1`,
      travellerId,
      listingId,
      travellerId,
      listingId,
    );
    return Boolean(row);
  }

  /**
   * A stay shares a night with the range when it starts before the range ends and ends after the range starts: its
   * nights are from check-in up to the night before check-out, the range's from `from` up to the night before `to`.
   */
  async findByHostInRange(hostId: string, from: string, to: string): Promise<BookingView[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings WHERE host_id = ? AND check_in < ? AND check_out > ?
       ORDER BY check_in COLLATE "C" ASC, listing_id COLLATE "C" ASC, id COLLATE "C" ASC`,
      hostId,
      to,
      from,
    );
    return rows.map(row => toView(row, this.clock()));
  }

  async findRequestedByHost(hostId: string): Promise<BookingView[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings WHERE host_id = ? AND status = 'requested'
       ORDER BY expires_at COLLATE "C" ASC, id COLLATE "C" ASC`,
      hostId,
    );
    return rows.map(row => toView(row, this.clock()));
  }

  /** The most recently made first; two made at one instant, the one stored later first. */
  private async list(column: 'traveller_id' | 'listing_id', value: string): Promise<BookingView[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings WHERE ${column} = ? ORDER BY made_at COLLATE "C" DESC, seq DESC`,
      value,
    );
    return rows.map(row => toView(row, this.clock()));
  }
}

/** The view reads the status at the moment it is read: a request past its time reads as expired. */
function toView(row: BookingRow, at: Date): BookingView {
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
    children: row.children,
    lines,
    nightlyPrices: JSON.parse(row.nightly_prices_json) as QuoteNight[],
    total: totalOf(lines),
    currency: row.currency,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    termsVersion: row.terms_version,
    introduction: row.introduction ?? null,
    event: row.event_json ? (JSON.parse(row.event_json) as BookingView['event']) : null,
    status,
    madeAt: row.made_at,
    paidAt: row.paid_at,
    paidBy: row.paid_at ? row.paid_by : null,
    ...(status === 'requested' && row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(status === 'cancelled' && row.cancelled_by && row.cancelled_at && row.refundable !== null
      ? {
          cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
          refund: { amount: row.refundable, status: 'owed' as const },
        }
      : {}),
  };
}
