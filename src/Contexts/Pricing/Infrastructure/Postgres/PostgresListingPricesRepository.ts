import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type PricesRow = {
  id: string;
  listing_id: string;
  version: number;
  extra_from_guests: number | null;
  extra_per_guest_per_night: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
};

/** Listings' prices in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class PostgresListingPricesRepository implements IListingPricesRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findByListing(listingId: string): Promise<ListingPrices | undefined> {
    const row = (await this.db.writer.get(
      'SELECT id, listing_id, version, extra_from_guests, extra_per_guest_per_night, last_minute_within_days, last_minute_percent FROM listing_prices WHERE listing_id = ?',
      listingId,
    )) as PricesRow | undefined;
    if (!row) return undefined;

    return ListingPrices.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      version: Number(row.version),
      extraGuestFee:
        row.extra_from_guests === null || row.extra_per_guest_per_night === null
          ? null
          : {
              fromGuests: Number(row.extra_from_guests),
              perGuestPerNight: Number(row.extra_per_guest_per_night),
            },
      lastMinuteDiscount:
        row.last_minute_within_days === null || row.last_minute_percent === null
          ? null
          : {
              withinDays: Number(row.last_minute_within_days),
              percent: Number(row.last_minute_percent),
            },
    });
  }

  async save(prices: ListingPrices): Promise<IResult<unknown>> {
    const snapshot = prices.toSnapshot();
    const { id, listingId, version, extraGuestFee, lastMinuteDiscount } = snapshot;
    const fromGuests = extraGuestFee?.fromGuests ?? null;
    const perGuestPerNight = extraGuestFee?.perGuestPerNight ?? null;
    const withinDays = lastMinuteDiscount?.withinDays ?? null;
    const lastMinutePercent = lastMinuteDiscount?.percent ?? null;
    try {
      if (version === 0) {
        await this.db.writer.run(
          'INSERT INTO listing_prices (id, listing_id, version, extra_from_guests, extra_per_guest_per_night, last_minute_within_days, last_minute_percent) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id,
          listingId,
          1,
          fromGuests,
          perGuestPerNight,
          withinDays,
          lastMinutePercent,
        );
        return Result.ok();
      }

      const { changes } = await this.db.writer.run(
        'UPDATE listing_prices SET version = ?, extra_from_guests = ?, extra_per_guest_per_night = ?, last_minute_within_days = ?, last_minute_percent = ? WHERE id = ? AND version = ?',
        version + 1,
        fromGuests,
        perGuestPerNight,
        withinDays,
        lastMinutePercent,
        id,
        version,
      );
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Pricing', 'The prices changed since they were read', { listingId }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
