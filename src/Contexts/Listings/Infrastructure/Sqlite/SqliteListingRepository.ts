import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ListingSnapshot } from '@Contexts/Listings/Domain/Listing/DTOs';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type ListingRow = {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
  created_at: string;
  first_published_at: string | null;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  version: number;
};

/** Listings in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class SqliteListingRepository implements IListingRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Listing | undefined> {
    const row = this.db.writer.prepare('SELECT * FROM listings WHERE id = ?').get(id.value) as ListingRow | undefined;
    return row ? Listing.fromSnapshot(toSnapshot(row)) : undefined;
  }

  async save(listing: Listing): Promise<IResult<unknown>> {
    const snapshot = listing.toSnapshot();
    const { id, version } = snapshot;
    const values = [
      snapshot.hostId,
      snapshot.title,
      snapshot.city,
      snapshot.capacity,
      snapshot.nightlyPrice,
      snapshot.cleaningFee,
      snapshot.cancellationPolicy,
      snapshot.status,
      snapshot.createdAt,
      snapshot.firstPublishedAt,
      snapshot.minNights,
      snapshot.maxNights,
      snapshot.touristTax,
      snapshot.bookingMode,
    ];
    try {
      if (version === 0) {
        this.db.writer
          .prepare(
            `INSERT INTO listings (host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
               status, created_at, first_published_at, min_nights, max_nights, tourist_tax, booking_mode, id, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(...values, id, 1);
        return Result.ok();
      }

      const { changes } = this.db.writer
        .prepare(
          `UPDATE listings SET host_id = ?, title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
             cancellation_policy = ?, status = ?, created_at = ?, first_published_at = ?, min_nights = ?,
             max_nights = ?, tourist_tax = ?, booking_mode = ?, version = ?
           WHERE id = ? AND version = ?`,
        )
        .run(...values, version + 1, id, version);
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Listings', 'The listing changed since it was read', { id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/** A stored row as the snapshot the aggregate is rebuilt from. */
function toSnapshot(row: ListingRow): ListingSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: Number(row.capacity),
    nightlyPrice: Number(row.nightly_price),
    cleaningFee: Number(row.cleaning_fee),
    cancellationPolicy: row.cancellation_policy,
    status: row.status as ListingSnapshot['status'],
    createdAt: row.created_at,
    firstPublishedAt: row.first_published_at,
    minNights: Number(row.min_nights),
    maxNights: Number(row.max_nights),
    touristTax: Number(row.tourist_tax),
    bookingMode: row.booking_mode,
    version: Number(row.version),
  };
}
