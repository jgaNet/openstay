import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ListingSnapshot } from '@Contexts/Listings/Domain/Listing/DTOs';
import { SeasonFields } from '@Contexts/Listings/Domain/Listing/Season';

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
  amenities: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
  latitude: number | null;
  longitude: number | null;
  weekly_discount: number;
  monthly_discount: number;
  booking_window_min_notice: number;
  booking_window_max_advance: number;
  arrival_check_in_days: string;
  arrival_check_out_days: string;
  organisation_id: string | null;
  version: number;
};

/** Listings in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class SqliteListingRepository implements IListingRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Listing | undefined> {
    const row = this.db.writer.prepare('SELECT * FROM listings WHERE id = ?').get(id.value) as ListingRow | undefined;
    return row ? Listing.fromSnapshot(toSnapshot(row, this.seasonsOf(id.value))) : undefined;
  }

  /** The seasons of a listing, read in date order: its own rows, the listing's state and its seasons saved together. */
  private seasonsOf(listingId: string): SeasonFields[] {
    const rows = this.db.writer
      .prepare(
        'SELECT from_night, to_night, nightly_price FROM listing_seasons WHERE listing_id = ? ORDER BY from_night',
      )
      .all(listingId) as SeasonRow[];
    return rows.map(row => ({
      from: row.from_night,
      to: row.to_night,
      nightlyPrice: Number(row.nightly_price),
    }));
  }

  /** A listing's seasons are replaced whole, as the aggregate holds them, in the transaction of its save. */
  private replaceSeasons(listingId: string, seasons: SeasonFields[]): void {
    this.db.writer.prepare('DELETE FROM listing_seasons WHERE listing_id = ?').run(listingId);
    const insert = this.db.writer.prepare(
      'INSERT INTO listing_seasons (listing_id, from_night, to_night, nightly_price) VALUES (?, ?, ?, ?)',
    );
    for (const season of seasons) insert.run(listingId, season.from, season.to, season.nightlyPrice);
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
      JSON.stringify(snapshot.amenities),
      snapshot.houseRules.pets ? 1 : 0,
      snapshot.houseRules.smoking ? 1 : 0,
      snapshot.houseRules.events ? 1 : 0,
      snapshot.houseRules.checkInFrom,
      snapshot.houseRules.checkOutBefore,
      snapshot.latitude,
      snapshot.longitude,
      snapshot.discounts.weeklyPercent,
      snapshot.discounts.monthlyPercent,
      snapshot.bookingWindow.minNoticeDays,
      snapshot.bookingWindow.maxAdvanceDays,
      JSON.stringify(snapshot.arrivalDays.checkInDays),
      JSON.stringify(snapshot.arrivalDays.checkOutDays),
      snapshot.organisationId,
    ];
    try {
      if (version === 0) {
        this.db.writer
          .prepare(
            `INSERT INTO listings (host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
               status, created_at, first_published_at, min_nights, max_nights, tourist_tax, booking_mode, amenities,
               house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before, latitude,
               longitude, weekly_discount, monthly_discount, booking_window_min_notice, booking_window_max_advance,
               arrival_check_in_days, arrival_check_out_days, organisation_id, id, version)
             VALUES (${Array(31).fill('?').join(', ')})`,
          )
          .run(...values, id, 1);
        this.replaceSeasons(id, snapshot.seasons);
        return Result.ok();
      }

      const { changes } = this.db.writer
        .prepare(
          `UPDATE listings SET host_id = ?, title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
             cancellation_policy = ?, status = ?, created_at = ?, first_published_at = ?, min_nights = ?,
             max_nights = ?, tourist_tax = ?, booking_mode = ?, amenities = ?, house_pets = ?, house_smoking = ?,
             house_events = ?, house_check_in_from = ?, house_check_out_before = ?, latitude = ?, longitude = ?,
             weekly_discount = ?, monthly_discount = ?, booking_window_min_notice = ?,
             booking_window_max_advance = ?, arrival_check_in_days = ?, arrival_check_out_days = ?, organisation_id = ?, version = ?
           WHERE id = ? AND version = ?`,
        )
        .run(...values, version + 1, id, version);
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Listings', 'The listing changed since it was read', { id }),
        );
      }
      this.replaceSeasons(id, snapshot.seasons);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

type SeasonRow = {
  from_night: string;
  to_night: string;
  nightly_price: number;
};

/** A stored row as the snapshot the aggregate is rebuilt from, with the seasons read for it. */
function toSnapshot(row: ListingRow, seasons: SeasonFields[]): ListingSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    organisationId: row.organisation_id,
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
    amenities: JSON.parse(row.amenities) as string[],
    houseRules: {
      pets: Number(row.house_pets) === 1,
      smoking: Number(row.house_smoking) === 1,
      events: Number(row.house_events) === 1,
      checkInFrom: row.house_check_in_from,
      checkOutBefore: row.house_check_out_before,
    },
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    seasons,
    discounts: { weeklyPercent: Number(row.weekly_discount), monthlyPercent: Number(row.monthly_discount) },
    bookingWindow: {
      minNoticeDays: Number(row.booking_window_min_notice),
      maxAdvanceDays: Number(row.booking_window_max_advance),
    },
    arrivalDays: {
      checkInDays: JSON.parse(row.arrival_check_in_days) as string[],
      checkOutDays: JSON.parse(row.arrival_check_out_days) as string[],
    },
    version: Number(row.version),
  };
}
