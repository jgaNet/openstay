import { IResult, Result } from '@Architecture/Domain';

import { IStayPrices, PricedLines, PricedStay } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { PromotionCodeNotAvailable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { IListingPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';
import { CardFees } from '@Contexts/Pricing/Domain/CardFee/CardFees';
import { CityTouristTax } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeUses';

/**
 * Answers Booking's IStayPrices from Pricing: the lines a stay costs, read from Pricing's read model, and the uses of a promotion
 * code, taken and given back through Pricing's port (ADR 45, ADR 47), and the card fee line a quote passes on (feature 90). Booking keeps what it is given in its quote, so a stay given
 * is never priced again. Pricing's refusals reach Booking as Booking's own, so that Booking names what it refused. The city's tourist tax
 * of a stay is worked out by Pricing's domain service from the city's rule (feature 91, ADR 90).
 */
export class PricingStayPrices implements IStayPrices {
  constructor(
    private readonly prices: IListingPriceQueries,
    private readonly codes: IPromotionCodeUses,
    private readonly cardFees: CardFees,
    private readonly cityTax: CityTouristTax,
  ) {}

  async linesOf(
    listingId: string,
    nightlyPrice: number,
    stay: PricedStay,
    at: Date,
    code: string | null,
  ): Promise<IResult<PricedLines>> {
    const priced = await this.prices.findStayLines(
      listingId,
      nightlyPrice,
      {
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests: stay.guests,
      },
      at,
      code,
    );
    if (priced.isFailure()) return Result.fail(new PromotionCodeNotAvailable());

    const nightlyPrices = priced.data.nightlyPrices.map(night => ({ date: night.date, price: night.nightlyPrice }));
    const cityTouristTax = await this.cityTax.of(stay.city, {
      guests: stay.guests,
      children: stay.children,
      nightlyPrices: nightlyPrices.map(night => night.price),
    });

    return Result.ok({
      lines: priced.data.lines.map(line => ({ label: line.label, for: line.for, amount: line.amount })),
      nightlyPrices,
      promotionCode: priced.data.promotionCode,
      cityTouristTax,
    });
  }

  async cardFeeOf(country: string, currency: string, total: number): Promise<IResult<number | null>> {
    return this.cardFees.lineFor({ country, currency, total });
  }

  async takeCodeUse(listingId: string, code: string): Promise<IResult<undefined>> {
    const taken = await this.codes.take(listingId, code);
    return taken.isFailure() ? Result.fail(new PromotionCodeNotAvailable()) : Result.ok();
  }

  async giveBackCodeUse(listingId: string, code: string): Promise<IResult<undefined>> {
    const given = await this.codes.giveBack(listingId, code);
    return given.isFailure() ? Result.fail(new PromotionCodeNotAvailable()) : Result.ok();
  }
}
