import { IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { LastMinuteDiscountFields } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { IStayPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IStayPriceQueries';
import { StayAsk, StayPrice, stayPrice } from '@Contexts/Pricing/Domain/ListingPrices/stayLines';
import {
  normalizedCode,
  PromotionCode,
  PromotionCodeOffer,
} from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { PromotionCodeNotUsable } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type PricesRow = {
  extra_from_guests: number | null;
  extra_per_guest_per_night: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
};

type PromotionRow = {
  id: string;
  listing_id: string;
  code: string;
  percent: number;
  uses: number;
  uses_taken: number;
  version: number;
};

/** The price lines a stay adds, read from the listing's prices and its promotion codes in the application's database. */
export class PostgresStayPriceQueries implements IStayPriceQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async stayPrice(listingId: string, stay: StayAsk, code?: string): Promise<IResult<StayPrice>> {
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

    const promotion = code === undefined ? undefined : await this.promotionOffer(listingId, code);
    if (promotion && promotion.isFailure()) return promotion;

    return Result.ok(stayPrice({ fee, lastMinute, promotion: promotion?.data }, stay));
  }

  /** The offer of a code the stay gives, or its refusal when the listing has no such code with a use left. */
  private async promotionOffer(listingId: string, code: string): Promise<IResult<PromotionCodeOffer>> {
    const row = (await this.db.reader.get(
      'SELECT id, listing_id, code, percent, uses, uses_taken, version FROM promotion_codes WHERE listing_id = ? AND code = ?',
      listingId,
      normalizedCode(code),
    )) as PromotionRow | undefined;
    if (!row) return Result.fail(new PromotionCodeNotUsable({ listingId, code }));

    return PromotionCode.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      version: Number(row.version),
      code: row.code,
      percent: Number(row.percent),
      uses: Number(row.uses),
      usesTaken: Number(row.uses_taken),
    }).offer();
  }
}
