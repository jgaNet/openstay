import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { LastMinuteDiscountFields } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';
import { IStayPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IStayPriceQueries';
import { StayAsk, stayLines } from '@Contexts/Pricing/Domain/ListingPrices/stayLines';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type PricesRow = {
  extra_from_guests: number | null;
  extra_per_guest_per_night: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
};

/** The price lines a stay adds, read from the listing's prices in the application's database. */
export class PostgresStayPriceQueries implements IStayPriceQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async stayLines(listingId: string, stay: StayAsk): Promise<PriceLine[]> {
    const row = (await this.db.reader.get(
      'SELECT extra_from_guests, extra_per_guest_per_night, last_minute_within_days, last_minute_percent FROM listing_prices WHERE listing_id = ?',
      listingId,
    )) as PricesRow | undefined;
    const fee: ExtraGuestFeeFields | undefined =
      row && row.extra_from_guests !== null && row.extra_per_guest_per_night !== null
        ? { fromGuests: Number(row.extra_from_guests), perGuestPerNight: Number(row.extra_per_guest_per_night) }
        : undefined;
    const lastMinute: LastMinuteDiscountFields | undefined =
      row && row.last_minute_within_days !== null && row.last_minute_percent !== null
        ? { withinDays: Number(row.last_minute_within_days), percent: Number(row.last_minute_percent) }
        : undefined;
    return stayLines({ fee, lastMinute }, stay);
  }
}
