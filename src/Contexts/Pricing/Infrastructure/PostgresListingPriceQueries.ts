import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IResult, Result } from '@Architecture/Domain';

import { daysToCheckIn, nightsBetween } from '@Contexts/Pricing/Domain/Night';
import {
  IListingPriceQueries,
  StayOfListing,
  StayPricingView,
} from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';
import { NightlyPrice, PricingTermsView } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';
import { SeasonalPrices, PricedNight } from '@Contexts/Pricing/Domain/ListingPrices/SeasonalPrices';
import { normaliseCode, usesLeftOf } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { PromotionCodeNotAvailable } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { stayPricing } from '@Contexts/Pricing/Domain/Stay/StayPriceLines';

type PromotionCodeLookup = { percent: number; uses: number; used: number };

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

  async findStayLines(
    listingId: string,
    nightlyPrice: number,
    stay: StayOfListing,
    at: Date,
    code: string | null,
  ): Promise<IResult<StayPricingView>> {
    const nights = nightsBetween(stay.checkIn, stay.checkOut);
    const seasonal = await this.#seasonalNightsBetween(listingId, stay.checkIn, stay.checkOut);
    // The nights line is the sum of the nights priced here, so the nights a quote shows add up to it by construction.
    const nightlyPrices = SeasonalPrices.fromNights(seasonal).pricesOf(nights, nightlyPrice);
    const nightsAmount = nightlyPrices.reduce((sum, each) => sum + each.nightlyPrice, 0);

    // A code the listing does not have, or has no use left, refuses the stay: it is not quoted with a code that cannot give its discount.
    const name = code === null ? null : normaliseCode(code);
    const promotion =
      name === null
        ? null
        : await this.database.get<PromotionCodeLookup>(
            'SELECT percent, uses, used FROM promotion_codes WHERE listing_id = ? AND code = ?',
            listingId,
            name,
          );
    if (code !== null && (!promotion || usesLeftOf(promotion) === 0)) {
      return Result.fail(new PromotionCodeNotAvailable(code));
    }

    const terms = (await this.findTerms([listingId])).get(listingId) ?? unsetTerms(listingId);
    const priced = stayPricing({
      nights: nights.length,
      guests: stay.guests,
      daysToCheckIn: daysToCheckIn(stay.checkIn, at),
      nightsAmount,
      discounts: terms.discounts,
      lastMinute: terms.lastMinute,
      extraGuests: terms.extraGuests,
      promotionCode: promotion ? { percent: promotion.percent } : null,
    });
    return Result.ok({ lines: priced.lines, nightlyPrices, promotionCode: priced.promotionCodeApplied ? name : null });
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
