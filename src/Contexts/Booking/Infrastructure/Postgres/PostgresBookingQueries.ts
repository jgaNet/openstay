import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';
import { NightlyPriceView } from '@Contexts/Booking/Application/ReadModel/NightlyPriceView';
import { BookingHistoryView } from '@Contexts/Booking/Application/ReadModel/BookingHistoryView';
import { BookingConditionsView } from '@Contexts/Booking/Application/ReadModel/BookingConditionsView';
import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { historyAt } from '@Contexts/Booking/Domain/Booking/BookingHistory';
import { BookingStatus, statusAt } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy, RefundStatus } from '@Contexts/Booking/Domain/Booking/Refund';
import { HistoryRow, stepsOf } from '@Contexts/Booking/Infrastructure/Postgres/bookingHistory';
import { ConditionsRow, conditionsOf } from '@Contexts/Booking/Infrastructure/Postgres/bookingConditions';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type BookingViewRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  nightly_prices: string;
  total: number;
  cancellation_policy: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
  status: string;
  expires_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  refundable: number | null;
  payment_due_by: string | null;
};

const COLUMNS = `id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, nightly_prices, total, cancellation_policy,
  house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before,
  status, expires_at, cancelled_by, cancelled_at, refundable, payment_due_by`;

/** Bookings as a screen reads them, from the reader connection: committed rows only. Most recent first where listed. */
export class PostgresBookingQueries implements IBookingQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async findView(id: string, at: Date = new Date()): Promise<BookingView | undefined> {
    const row = (await this.db.reader.get(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`, id)) as
      BookingViewRow | undefined;
    return row ? toView(row, at) : undefined;
  }

  async forTraveller(travellerId: string, at: Date = new Date()): Promise<BookingView[]> {
    return this.list(`WHERE traveller_id = ?`, travellerId, at);
  }

  async forListing(listingId: string, at: Date = new Date()): Promise<BookingView[]> {
    return this.list(`WHERE listing_id = ?`, listingId, at);
  }

  async forHostedListings(
    listingIds: string[],
    from: string,
    to: string,
    at: Date = new Date(),
  ): Promise<BookingView[]> {
    if (listingIds.length === 0) return [];
    const marks = listingIds.map(() => '?').join(', ');
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM bookings
         WHERE listing_id IN (${marks}) AND check_in < ? AND check_out > ? AND status IN (?, ?)
         ORDER BY check_in, listing_id, id`,
      ...listingIds,
      to,
      from,
      BookingStatus.REQUESTED,
      BookingStatus.CONFIRMED,
    )) as BookingViewRow[];
    return rows
      .map(row => toView(row, at))
      .filter(view => view.status === BookingStatus.REQUESTED || view.status === BookingStatus.CONFIRMED);
  }

  async findHistory(id: string, at: Date = new Date()): Promise<BookingHistoryView | undefined> {
    const row = (await this.db.reader.get(
      `SELECT id, listing_id, status, created_at, expires_at, traveller_id, host_id, cancelled_by, cancelled_at
         FROM bookings WHERE id = ?`,
      id,
    )) as (HistoryRow & { listing_id: string }) | undefined;
    if (!row) return undefined;

    const expiresAt = row.expires_at ? new Date(row.expires_at) : undefined;
    const steps = historyAt(await stepsOf(this.db.reader, row), expiresAt, at);
    return {
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      steps: steps.map(step => ({ status: step.status, by: step.by, at: step.at.toISOString() })),
    };
  }

  async findConditions(id: string): Promise<BookingConditionsView | undefined> {
    const row = (await this.db.reader.get(`SELECT ${COLUMNS}, created_at FROM bookings WHERE id = ?`, id)) as
      (BookingViewRow & ConditionsRow) | undefined;
    if (!row) return undefined;

    return {
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      versions: (await conditionsOf(this.db.reader, row)).map((version, index) => ({
        version: index + 1,
        since: version.since,
        by: version.by,
        checkIn: version.checkIn,
        checkOut: version.checkOut,
        guests: version.guests,
        lines: version.lines,
        total: version.lines.reduce((sum, line) => sum + line.amount, 0),
        cancellationPolicy: version.cancellationPolicy,
        houseRules: version.houseRules,
      })),
    };
  }

  private async list(where: string, key: string, at: Date): Promise<BookingView[]> {
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM bookings ${where} ORDER BY created_at DESC, seq DESC`,
      key,
    )) as BookingViewRow[];
    return rows.map(row => toView(row, at));
  }
}

/** The status is read as of `at`: a request past its time reads as expired, and only a waiting request says when it ends. */
function toView(row: BookingViewRow, at: Date): BookingView {
  const expiresAt = row.expires_at ? new Date(row.expires_at) : undefined;
  const status = statusAt(row.status as BookingStatus, expiresAt, at);
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: Number(row.guests),
    lines: JSON.parse(row.lines) as BookingLine[],
    nightlyPrices: JSON.parse(row.nightly_prices) as NightlyPriceView[],
    total: Number(row.total),
    cancellationPolicy: row.cancellation_policy,
    houseRules: {
      pets: Number(row.house_pets) === 1,
      smoking: Number(row.house_smoking) === 1,
      events: Number(row.house_events) === 1,
      checkInFrom: row.house_check_in_from,
      checkOutBefore: row.house_check_out_before,
    },
    status,
    ...(row.payment_due_by ? { paymentDueBy: row.payment_due_by } : {}),
    ...(status === BookingStatus.REQUESTED && row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(status === BookingStatus.CANCELLED ? cancellationOf(row) : {}),
  };
}

/** A cancelled booking's cancellation, and its refund: what is owed back, which is never read as refunded. */
function cancellationOf(row: BookingViewRow): Pick<BookingView, 'cancellation' | 'refund'> {
  const refundable = Number(row.refundable ?? 0);
  return {
    cancellation: {
      by: row.cancelled_by as CancelledBy,
      at: row.cancelled_at ?? '',
      refundable,
    },
    refund: { amount: refundable, status: RefundStatus.OWED },
  };
}
