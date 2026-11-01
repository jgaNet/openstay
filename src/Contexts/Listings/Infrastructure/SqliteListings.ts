import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { Listing, ListingSnapshot } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IPublishedListings, PublishedListing } from '@Contexts/Listings/Domain/Ports/IPublishedListings';

type ListingRow = {
  id: string;
  host_id: string;
  created_at: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
  first_published_at: string | null;
  version: number;
};

const COLUMNS =
  'id, host_id, created_at, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, version';

/**
 * The listings in the application's database: the write side and the read side of one table. A save over a
 * version another writer has moved past updates no row, and is refused as a concurrency conflict (ADR 8).
 */
export class SqliteListings implements IListings, IListingQueries, IPublishedListings {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS listings (
        id TEXT PRIMARY KEY,
        host_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        title TEXT NOT NULL,
        city TEXT NOT NULL,
        capacity INTEGER NOT NULL,
        nightly_price INTEGER NOT NULL,
        cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        status TEXT NOT NULL,
        first_published_at TEXT,
        version INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
    `);
  }

  async load(id: string): Promise<Listing | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as
      ListingRow | undefined;
    return row ? Listing.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(listing: Listing): Promise<IResult<unknown>> {
    const snapshot = listing.toSnapshot();
    const { description } = snapshot;
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      connection
        .prepare(`INSERT INTO listings (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          snapshot.id,
          snapshot.hostId,
          snapshot.createdAt,
          description.title,
          description.city,
          description.capacity,
          description.nightlyPrice,
          description.cleaningFee,
          description.cancellationPolicy,
          snapshot.status,
          snapshot.firstPublishedAt,
          snapshot.version + 1,
        );
      return Result.ok();
    }

    const updated = connection
      .prepare(
        `UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
           cancellation_policy = ?, status = ?, first_published_at = ?, version = ?
         WHERE id = ? AND version = ?`,
      )
      .run(
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        snapshot.status,
        snapshot.firstPublishedAt,
        snapshot.version + 1,
        snapshot.id,
        snapshot.version,
      );

    if (updated.changes === 0) {
      return Result.fail(new ConcurrencyConflictException('Listings', 'The listing changed since it was read'));
    }
    return Result.ok();
  }

  async findById(id: string): Promise<ListingReadModel | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as
      ListingRow | undefined;
    return row ? toReadModel(row) : null;
  }

  async findPublishedInCity(city: string, guests: number): Promise<PublishedListing[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM listings WHERE status = ? AND capacity >= ?
         ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      )
      .all(ListingStatus.PUBLISHED, guests) as ListingRow[];
    const wanted = city.toLowerCase();
    return rows
      .filter(row => row.city.toLowerCase() === wanted)
      .map(row => ({ ...toReadModel(row), firstPublishedAt: row.first_published_at as string }));
  }

  async findByHost(hostId: string): Promise<ListingReadModel[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC`)
      .all(hostId) as ListingRow[];
    return rows.map(toReadModel);
  }
}

function toSnapshot(row: ListingRow): ListingSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    createdAt: row.created_at,
    description: {
      title: row.title,
      city: row.city,
      capacity: row.capacity,
      nightlyPrice: row.nightly_price,
      cleaningFee: row.cleaning_fee,
      cancellationPolicy: row.cancellation_policy,
    },
    status: row.status,
    firstPublishedAt: row.first_published_at,
    version: row.version,
  };
}

function toReadModel(row: ListingRow): ListingReadModel {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy as CancellationPolicy,
    status: row.status as ListingStatus,
  };
}
