import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { daysToCheckIn, nightsBetween } from '@Contexts/Pricing/Domain/Night';
import { IListingPriceQueries, StayOfListing } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';
import { NightlyPrice, PriceLine, PricingTermsView } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';
import { SeasonalPrices, PricedNight } from '@Contexts/Pricing/Domain/ListingPrices/SeasonalPrices';
import { stayPriceLines } from '@Contexts/Pricing/Domain/Stay/StayPriceLines';

type Row = {
  listing_id: string;
  weekly_discount_percent: number;
  monthly_discount_percent: number;
  extra_guests_from: number | null;
  extra_guest_fee: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
};

/**
 * The prices of the listings as read models, from Pricing's tables. A listing never priced reads as the unset prices: no
 * discount and no extra guest fee, and each night at the nightly price the asking side gives. Stateless over the database, so
 * the contexts that ask may each hold one (ADR 44).
 */
export class PostgresListingPriceQueries implements IListingPriceQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findTerms(listingIds: string[]): Promise<Map<string, PricingTermsView>> {
    const terms = new Map<string, PricingTermsView>(listingIds.map(id => [id, unsetTerms(id)]));
    if (listingIds.length === 0) return terms;

    const rows = await this.database.all<Row>(
      `SELECT * FROM listing_prices WHERE listing_id IN (${listingIds.map(() => '?').join(', ')})`,
      ...listingIds,
    );
    for (const row of rows) {
      terms.set(row.listing_id, {
        listingId: row.listing_id,
        discounts: { weeklyPercent: row.weekly_discount_percent, monthlyPercent: row.monthly_discount_percent },
        extraGuests:
          row.extra_guests_from === null || row.extra_guest_fee === null
            ? null
            : { fromGuests: row.extra_guests_from, perGuestPerNight: row.extra_guest_fee },
        lastMinute:
          row.last_minute_within_days === null || row.last_minute_percent === null
            ? null
            : { withinDays: row.last_minute_within_days, percent: row.last_minute_percent },
      });
    }
    return terms;
  }

  async findNightlyPrices(listingId: string, from: string, to: string, nightlyPrice: number): Promise<NightlyPrice[]> {
    const seasonal = await this.#seasonalNightsBetween(listingId, from, to);
    return SeasonalPrices.fromNights(seasonal).pricesOf(nightsBetween(from, to), nightlyPrice);
  }

  async findStayLines(listingId: string, nightlyPrice: number, stay: StayOfListing, at: Date): Promise<PriceLine[]> {
    const nights = nightsBetween(stay.checkIn, stay.checkOut);
    const seasonal = await this.#seasonalNightsBetween(listingId, stay.checkIn, stay.checkOut);
    const nightsAmount = SeasonalPrices.fromNights(seasonal)
      .pricesOf(nights, nightlyPrice)
      .reduce((sum, each) => sum + each.nightlyPrice, 0);

    const terms = (await this.findTerms([listingId])).get(listingId) ?? unsetTerms(listingId);
    return stayPriceLines({
      nights: nights.length,
      guests: stay.guests,
      daysToCheckIn: daysToCheckIn(stay.checkIn, at),
      nightsAmount,
      discounts: terms.discounts,
      lastMinute: terms.lastMinute,
      extraGuests: terms.extraGuests,
    });
  }

  async #seasonalNightsBetween(listingId: string, from: string, to: string): Promise<PricedNight[]> {
    const rows = await this.database.all<{ night: string; nightly_price: number }>(
      'SELECT night, nightly_price FROM listing_priced_nights WHERE listing_id = ? AND night >= ? AND night < ? ORDER BY night COLLATE "C"',
      listingId,
      from,
      to,
    );
    return rows.map(each => ({ night: each.night, nightlyPrice: each.nightly_price }));
  }
}

function unsetTerms(listingId: string): PricingTermsView {
  return { listingId, discounts: { weeklyPercent: 0, monthlyPercent: 0 }, extraGuests: null, lastMinute: null };
}
