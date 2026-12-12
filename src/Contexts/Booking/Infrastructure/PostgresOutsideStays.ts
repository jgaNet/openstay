import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { OutsideChannel } from '@Contexts/Booking/Domain/OutsideStay/OutsideChannel';
import {
  OutsideStay,
  OutsideStaySnapshot,
  OutsideStaySource,
  OutsideStayStatus,
  viewOf,
} from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';
import { OutsideStayView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

/**
 * One row a stay taken elsewhere (the outside-stays storm). Its nights are written YYYY-MM-DD and its instants in ISO 8601, which both sort
 * as text. One event of one outside calendar has one stay standing for it, at most: the partial unique index refuses a second.
 */
export const OUTSIDE_STAYS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS outside_stays (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    source TEXT NOT NULL,
    url TEXT,
    uid TEXT,
    from_night TEXT NOT NULL,
    to_night TEXT NOT NULL,
    channel TEXT,
    guest_name TEXT,
    guests INTEGER,
    amount INTEGER,
    currency TEXT,
    notes TEXT,
    status TEXT NOT NULL,
    ended_at TEXT,
    guest_erased_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS outside_stays_by_listing ON outside_stays (listing_id, from_night);
  CREATE INDEX IF NOT EXISTS outside_stays_by_host ON outside_stays (host_id, from_night);
  CREATE UNIQUE INDEX IF NOT EXISTS outside_stays_one_per_event ON outside_stays (listing_id, url, uid)
    WHERE source = 'imported' AND status = 'active';
`;

type Row = {
  id: string;
  listing_id: string;
  host_id: string;
  source: string;
  url: string | null;
  uid: string | null;
  from_night: string;
  to_night: string;
  channel: string | null;
  guest_name: string | null;
  guests: number | null;
  amount: number | null;
  currency: string | null;
  notes: string | null;
  status: string;
  ended_at: string | null;
  guest_erased_at: string | null;
  version: number;
};

function snapshotOf(row: Row): OutsideStaySnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    hostId: row.host_id,
    source: row.source as OutsideStaySource,
    url: row.url,
    uid: row.uid,
    from: row.from_night,
    to: row.to_night,
    channel: row.channel as OutsideChannel | null,
    guestName: row.guest_name,
    guests: row.guests === null ? null : Number(row.guests),
    amount: row.amount === null ? null : Number(row.amount),
    currency: row.currency as CurrencyCode | null,
    notes: row.notes,
    status: row.status as OutsideStayStatus,
    endedAt: row.ended_at,
    guestErasedAt: row.guest_erased_at,
    version: row.version,
  };
}

const stayOf = (row: Row) => OutsideStay.fromSnapshot(snapshotOf(row));

/**
 * The stays taken elsewhere in Booking's schema, as aggregates and as the screens read them. The version is the optimistic-concurrency
 * check: a stay read at version n is stored at n + 1 only if its row is still at n; a second stay standing for one event is a conflict.
 */
export class PostgresOutsideStays implements IOutsideStayRepository, IOutsideStayQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('booking', OUTSIDE_STAYS_SCHEMA);
  }

  async findById(id: string): Promise<OutsideStay | null> {
    const row = await this.database.get<Row>('SELECT * FROM outside_stays WHERE id = ?', id);
    return row ? stayOf(row) : null;
  }

  async findImportedByListing(listingId: string): Promise<OutsideStay[]> {
    const rows = await this.database.all<Row>(
      `SELECT * FROM outside_stays WHERE listing_id = ? AND source = 'imported' AND status = 'active' ORDER BY id COLLATE "C"`,
      listingId,
    );
    return rows.map(stayOf);
  }

  async findKeepingGuestOf(hostId: string): Promise<OutsideStay[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM outside_stays WHERE host_id = ? AND guest_name IS NOT NULL ORDER BY id COLLATE "C"',
      hostId,
    );
    return rows.map(stayOf);
  }

  async findKeepingGuestEndedBy(day: string): Promise<OutsideStay[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM outside_stays WHERE guest_name IS NOT NULL AND to_night <= ? ORDER BY id COLLATE "C"',
      day,
    );
    return rows.map(stayOf);
  }

  async ofListing(listingId: string): Promise<OutsideStayView[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM outside_stays WHERE listing_id = ? ORDER BY from_night COLLATE "C", id COLLATE "C"',
      listingId,
    );
    return rows.map(row => viewOf(snapshotOf(row)));
  }

  async ofHostBetween(hostId: string, from: string, to: string): Promise<OutsideStayView[]> {
    const rows = await this.database.all<Row>(
      `SELECT * FROM outside_stays WHERE host_id = ? AND from_night < ? AND to_night > ?
        ORDER BY from_night COLLATE "C", listing_id COLLATE "C", id COLLATE "C"`,
      hostId,
      to,
      from,
    );
    return rows.map(row => viewOf(snapshotOf(row)));
  }

  async save(stay: OutsideStay): Promise<IResult<undefined>> {
    const s = stay.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Booking', 'The stay changed since it was read', { id: s.id }));

    if (stay.version === 0) {
      try {
        await this.database.run(
          `INSERT INTO outside_stays (id, listing_id, host_id, source, url, uid, from_night, to_night, channel, guest_name, guests,
             amount, currency, notes, status, ended_at, guest_erased_at, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          s.id,
          s.listingId,
          s.hostId,
          s.source,
          s.url,
          s.uid,
          s.from,
          s.to,
          s.channel,
          s.guestName,
          s.guests,
          s.amount,
          s.currency,
          s.notes,
          s.status,
          s.endedAt,
          s.guestErasedAt,
        );
      } catch (error) {
        // Two sweeps that saw one new event race on its one stay; the second is a conflict (PostgreSQL error 23505).
        if ((error as { code?: string }).code === '23505') return conflict();
        throw error;
      }
      return Result.ok();
    }

    const changes = await this.database.run(
      `UPDATE outside_stays SET from_night = ?, to_night = ?, channel = ?, guest_name = ?, guests = ?, amount = ?, currency = ?,
         notes = ?, status = ?, ended_at = ?, guest_erased_at = ?, version = ?
       WHERE id = ? AND version = ?`,
      s.from,
      s.to,
      s.channel,
      s.guestName,
      s.guests,
      s.amount,
      s.currency,
      s.notes,
      s.status,
      s.endedAt,
      s.guestErasedAt,
      stay.version + 1,
      s.id,
      stay.version,
    );
    return changes === 0 ? conflict() : Result.ok();
  }
}
