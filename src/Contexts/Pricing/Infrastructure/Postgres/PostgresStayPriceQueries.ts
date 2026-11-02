import { extraGuestLines, PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';
import { IStayPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IStayPriceQueries';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** The price lines a stay adds, read from the listing's prices in the application's database. */
export class PostgresStayPriceQueries implements IStayPriceQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async extraGuestLines(listingId: string, stay: { guests: number; nights: number }): Promise<PriceLine[]> {
    const row = (await this.db.reader.get(
      'SELECT extra_from_guests, extra_per_guest_per_night FROM listing_prices WHERE listing_id = ?',
      listingId,
    )) as { extra_from_guests: number | null; extra_per_guest_per_night: number | null } | undefined;
    const fee =
      row && row.extra_from_guests !== null && row.extra_per_guest_per_night !== null
        ? { fromGuests: Number(row.extra_from_guests), perGuestPerNight: Number(row.extra_per_guest_per_night) }
        : undefined;
    return extraGuestLines(fee, stay);
  }
}
