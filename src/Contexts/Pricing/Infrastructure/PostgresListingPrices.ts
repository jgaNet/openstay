import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ListingPrices, ListingPricesSnapshot } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { PricedNight } from '@Contexts/Pricing/Domain/ListingPrices/SeasonalPrices';

/**
 * The prices of the listings in the database, in the `pricing` schema. Pricing's tables are its own: a listing's prices are
 * kept here once Pricing has them, and the listing's own columns and nights that Listings held before (ADR 45) are copied
 * here once, by the statement below, for each listing that has no prices here yet. A listing copied keeps its discounts and
 * its seasons; a listing created after is copied with no discount and no season, as its listing columns hold them.
 */
export const PRICING_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listing_prices (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    weekly_discount_percent INTEGER NOT NULL DEFAULT 0,
    monthly_discount_percent INTEGER NOT NULL DEFAULT 0,
    extra_guests_from INTEGER,
    extra_guest_fee INTEGER,
    version INTEGER NOT NULL
  );
  ALTER TABLE listing_prices ADD COLUMN IF NOT EXISTS last_minute_within_days INTEGER;
  ALTER TABLE listing_prices ADD COLUMN IF NOT EXISTS last_minute_percent INTEGER;
  CREATE TABLE IF NOT EXISTS listing_priced_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    nightly_price INTEGER NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
`;

/** What changed the pricing tables once (ADR 207): the discounts and seasonal prices the listings held before Pricing kept them are copied. */
export const PRICING_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-listing-prices-from-listings',
    `
  WITH copied AS (
    INSERT INTO listing_prices (id, listing_id, weekly_discount_percent, monthly_discount_percent, version)
    SELECT gen_random_uuid()::text, l.id, l.weekly_discount_percent, l.monthly_discount_percent, 1
    FROM listings l
    WHERE NOT EXISTS (SELECT 1 FROM listing_prices p WHERE p.listing_id = l.id)
    ON CONFLICT (listing_id) DO NOTHING
    RETURNING listing_id
  )
  INSERT INTO listing_priced_nights (listing_id, night, nightly_price)
  SELECT s.listing_id, s.night, s.nightly_price
  FROM listing_seasonal_prices s
  JOIN copied c ON c.listing_id = s.listing_id
  ON CONFLICT (listing_id, night) DO NOTHING;
`,
  ],
];

type Row = {
  id: string;
  listing_id: string;
  weekly_discount_percent: number;
  monthly_discount_percent: number;
  extra_guests_from: number | null;
  extra_guest_fee: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
  version: number;
};

/**
 * The prices of the listings, read and saved as aggregates. The version is the optimistic-concurrency check (ADR 8): prices
 * read at version n are stored at n + 1 only if their row is still at n, and otherwise the save is a conflict the handler
 * re-decides. Two commands that both set the prices of a listing for the first time meet on its one row: the second is a
 * conflict too.
 */
export class PostgresListingPrices implements IListingPricesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('pricing', PRICING_SCHEMA);
    for (const [id, sql] of PRICING_MIGRATIONS) database.migration(id, 'pricing', sql);
  }

  async findByListing(listingId: string): Promise<ListingPrices | null> {
    const row = await this.database.get<Row>('SELECT * FROM listing_prices WHERE listing_id = ?', listingId);
    if (!row) return null;
    const nights = await this.database.all<{ night: string; nightly_price: number }>(
      'SELECT night, nightly_price FROM listing_priced_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      listingId,
    );
    return ListingPrices.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      seasonalPrices: nights.map(each => ({ night: each.night, nightlyPrice: each.nightly_price })),
      discounts: { weeklyPercent: row.weekly_discount_percent, monthlyPercent: row.monthly_discount_percent },
      extraGuests:
        row.extra_guests_from === null || row.extra_guest_fee === null
          ? null
          : { fromGuests: row.extra_guests_from, perGuestPerNight: row.extra_guest_fee },
      lastMinute:
        row.last_minute_within_days === null || row.last_minute_percent === null
          ? null
          : { withinDays: row.last_minute_within_days, percent: row.last_minute_percent },
      version: row.version,
    });
  }

  async save(prices: ListingPrices): Promise<IResult<undefined>> {
    const s = prices.toSnapshot();
    const extraGuests = s.extraGuests;

    if (prices.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO listing_prices (id, listing_id, weekly_discount_percent, monthly_discount_percent, extra_guests_from, extra_guest_fee, last_minute_within_days, last_minute_percent, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (listing_id) DO NOTHING',
        s.id,
        s.listingId,
        s.discounts.weeklyPercent,
        s.discounts.monthlyPercent,
        extraGuests?.fromGuests ?? null,
        extraGuests?.perGuestPerNight ?? null,
        s.lastMinute?.withinDays ?? null,
        s.lastMinute?.percent ?? null,
        1,
      );
      if (inserted === 0) return conflict(s.listingId);
      await writeNights(this.database, s.listingId, s.seasonalPrices, { replace: false });
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE listing_prices SET weekly_discount_percent = ?, monthly_discount_percent = ?, extra_guests_from = ?, extra_guest_fee = ?, last_minute_within_days = ?, last_minute_percent = ?, version = ? WHERE id = ? AND version = ?',
      s.discounts.weeklyPercent,
      s.discounts.monthlyPercent,
      extraGuests?.fromGuests ?? null,
      extraGuests?.perGuestPerNight ?? null,
      s.lastMinute?.withinDays ?? null,
      s.lastMinute?.percent ?? null,
      prices.version + 1,
      s.id,
      prices.version,
    );
    if (changes === 0) return conflict(s.listingId);
    await writeNights(this.database, s.listingId, s.seasonalPrices, { replace: true });
    return Result.ok();
  }
}

function conflict(listingId: ListingPricesSnapshot['listingId']): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Pricing', 'The listing prices changed since they were read', { listingId }),
  );
}

/**
 * The priced nights of a listing, one row each. Saved with the prices and in the same unit of work: a save the version
 * check refuses writes none of them. Prices already stored have their rows replaced by the ones they hold.
 */
async function writeNights(
  database: PostgresDatabase,
  listingId: string,
  nights: PricedNight[],
  { replace }: { replace: boolean },
): Promise<void> {
  if (replace) await database.run('DELETE FROM listing_priced_nights WHERE listing_id = ?', listingId);
  for (const each of nights) {
    await database.run(
      'INSERT INTO listing_priced_nights (listing_id, night, nightly_price) VALUES (?, ?, ?)',
      listingId,
      each.night,
      each.nightlyPrice,
    );
  }
}
