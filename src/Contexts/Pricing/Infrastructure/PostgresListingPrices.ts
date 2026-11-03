import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IListingPrices } from '@Contexts/Pricing/Application/Ports/IListingPrices';
import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { LastMinuteDiscountFields } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';

type PricesRow = {
  id: string;
  listing_id: string;
  extra_guests: string | null;
  last_minute: string | null;
  version: number;
};

/** The terms of the listings' prices in the application's database, one row per listing, written at the version they were read at. */
export class PostgresListingPrices implements IListingPrices, IExtraGuestFees, ILastMinuteDiscounts {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS pricing',
      `CREATE TABLE IF NOT EXISTS pricing.listing_prices (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL UNIQUE,
        extra_guests TEXT,
        version INTEGER NOT NULL
      )`,
      // The last-minute discount is added to a database made before it (feature 42), as the discounts were (ADR 20).
      'ALTER TABLE pricing.listing_prices ADD COLUMN IF NOT EXISTS last_minute TEXT',
    );
  }

  async load(listingId: string): Promise<ListingPrices | null> {
    const row = await this.row(listingId);
    if (!row) return null;
    return ListingPrices.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      extraGuests: row.extra_guests ? (JSON.parse(row.extra_guests) as ExtraGuestFeeFields) : null,
      lastMinute: row.last_minute ? (JSON.parse(row.last_minute) as LastMinuteDiscountFields) : null,
      version: row.version,
    });
  }

  async save(prices: ListingPrices): Promise<IResult<unknown>> {
    const snapshot = prices.toSnapshot();
    const extraGuests = snapshot.extraGuests ? JSON.stringify(snapshot.extraGuests) : null;
    const lastMinute = snapshot.lastMinute ? JSON.stringify(snapshot.lastMinute) : null;
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Pricing', "The listing's prices changed since they were read"));

    if (snapshot.version === 0) {
      const inserted = await this.database.query(
        'INSERT INTO pricing.listing_prices (id, listing_id, extra_guests, last_minute, version) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
        [snapshot.id, snapshot.listingId, extraGuests, lastMinute, snapshot.version + 1],
      );
      return inserted.rowCount === 0 ? conflict() : Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE pricing.listing_prices SET extra_guests = $1, last_minute = $2, version = $3 WHERE id = $4 AND version = $5',
      [extraGuests, lastMinute, snapshot.version + 1, snapshot.id, snapshot.version],
    );
    return updated.rowCount === 0 ? conflict() : Result.ok();
  }

  async findOfListing(listingId: string): Promise<ExtraGuestFeeFields | null> {
    const row = await this.row(listingId);
    return row?.extra_guests ? (JSON.parse(row.extra_guests) as ExtraGuestFeeFields) : null;
  }

  async findLastMinuteOfListing(listingId: string): Promise<LastMinuteDiscountFields | null> {
    const row = await this.row(listingId);
    return row?.last_minute ? (JSON.parse(row.last_minute) as LastMinuteDiscountFields) : null;
  }

  private async row(listingId: string): Promise<PricesRow | undefined> {
    const { rows } = await this.database.query<PricesRow>(
      'SELECT id, listing_id, extra_guests, last_minute, version FROM pricing.listing_prices WHERE listing_id = $1',
      [listingId],
    );
    return rows[0];
  }
}
