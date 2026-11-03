import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IListingPrices } from '@Contexts/Pricing/Application/Ports/IListingPrices';
import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';

type PricesRow = { id: string; listing_id: string; extra_guests: string | null; version: number };

/** The terms of the listings' prices in the application's database, one row per listing, written at the version they were read at. */
export class PostgresListingPrices implements IListingPrices, IExtraGuestFees {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS pricing',
      `CREATE TABLE IF NOT EXISTS pricing.listing_prices (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL UNIQUE,
        extra_guests TEXT,
        version INTEGER NOT NULL
      )`,
    );
  }

  async load(listingId: string): Promise<ListingPrices | null> {
    const row = await this.row(listingId);
    if (!row) return null;
    return ListingPrices.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      extraGuests: row.extra_guests ? (JSON.parse(row.extra_guests) as ExtraGuestFeeFields) : null,
      version: row.version,
    });
  }

  async save(prices: ListingPrices): Promise<IResult<unknown>> {
    const snapshot = prices.toSnapshot();
    const extraGuests = snapshot.extraGuests ? JSON.stringify(snapshot.extraGuests) : null;
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Pricing', "The listing's prices changed since they were read"));

    if (snapshot.version === 0) {
      const inserted = await this.database.query(
        'INSERT INTO pricing.listing_prices (id, listing_id, extra_guests, version) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [snapshot.id, snapshot.listingId, extraGuests, snapshot.version + 1],
      );
      return inserted.rowCount === 0 ? conflict() : Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE pricing.listing_prices SET extra_guests = $1, version = $2 WHERE id = $3 AND version = $4',
      [extraGuests, snapshot.version + 1, snapshot.id, snapshot.version],
    );
    return updated.rowCount === 0 ? conflict() : Result.ok();
  }

  async findOfListing(listingId: string): Promise<ExtraGuestFeeFields | null> {
    const row = await this.row(listingId);
    return row?.extra_guests ? (JSON.parse(row.extra_guests) as ExtraGuestFeeFields) : null;
  }

  private async row(listingId: string): Promise<PricesRow | undefined> {
    const { rows } = await this.database.query<PricesRow>(
      'SELECT id, listing_id, extra_guests, version FROM pricing.listing_prices WHERE listing_id = $1',
      [listingId],
    );
    return rows[0];
  }
}
