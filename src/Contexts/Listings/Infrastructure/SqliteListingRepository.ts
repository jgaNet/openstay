import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ListingRow, listingsTable, toSnapshot } from '@Contexts/Listings/Infrastructure/SqliteListingStore';

/**
 * Listings in SQLite. A save joins the unit of work's transaction, so the listing is stored with the
 * facts it recorded (the outbox) or not at all; the version is checked when asked, and again by the
 * write itself at commit (UPDATE ... WHERE version = ?), which is the check that is atomic.
 */
export class SqliteListingRepository implements IListingRepository {
  constructor(private readonly source: SqliteDataSource) {
    listingsTable(source);
  }

  async findById(id: string): Promise<Listing | null> {
    const row = this.source.database.prepare('SELECT * FROM listings WHERE id = ?').get(id) as ListingRow | undefined;
    return row ? Listing.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(listing: Listing): Promise<IResult<void>> {
    const stored = this.source.database.prepare('SELECT version FROM listings WHERE id = ?').get(listing._id.value) as
      { version: number } | undefined;
    if ((stored?.version ?? 0) !== listing.version) {
      return Result.fail(
        new ConcurrencyConflictException('Listings', 'The listing changed since it was read', {
          id: listing._id.value,
        }),
      );
    }
    const s = listing.toSnapshot();
    SqliteUnitOfWork.write(this.source, database => {
      const changes = stored
        ? database
            .prepare(
              `UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
                 cancellation_policy = ?, status = ?, first_published_at = ?, min_nights = ?, max_nights = ?,
                 tourist_tax = ?, booking_mode = ?, version = ?
               WHERE id = ? AND version = ?`,
            )
            .run(
              s.title,
              s.city,
              s.capacity,
              s.nightlyPrice,
              s.cleaningFee,
              s.cancellationPolicy,
              s.status,
              s.firstPublishedAt,
              s.minNights,
              s.maxNights,
              s.touristTax,
              s.bookingMode,
              s.version + 1,
              s.id,
              s.version,
            ).changes
        : database
            .prepare(
              `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee,
                 cancellation_policy, status, drafted_at, first_published_at, min_nights, max_nights, tourist_tax,
                 booking_mode, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              s.id,
              s.hostId,
              s.title,
              s.city,
              s.capacity,
              s.nightlyPrice,
              s.cleaningFee,
              s.cancellationPolicy,
              s.status,
              s.draftedAt,
              s.firstPublishedAt,
              s.minNights,
              s.maxNights,
              s.touristTax,
              s.bookingMode,
              s.version + 1,
            ).changes;
      if (changes !== 1) throw new Error(`Listing ${s.id} changed since it was read`);
    });
    return Result.ok();
  }
}
