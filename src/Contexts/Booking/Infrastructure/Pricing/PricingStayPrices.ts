import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IStayPrices, StayPrice, StayPriceAsk } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { PromotionCodeNotUsable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { IStayPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IStayPriceQueries';
import { PromotionCodeNotUsable as PricingPromotionCodeNotUsable } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeUses';

/**
 * Answers Booking's StayPrices port from Pricing: its read side for the lines, its promotion codes for their uses. Each line
 * Pricing gives becomes a quote line as it is; a code Pricing refuses is refused in Booking's own words.
 */
export class PricingStayPrices implements IStayPrices {
  constructor(
    private readonly prices: IStayPriceQueries,
    private readonly promotionCodes: IPromotionCodeUses,
  ) {}

  async linesOf(listingId: string, stay: StayPriceAsk): Promise<QuoteLine[]> {
    const price = await this.priceOf(listingId, stay);
    // Without a code Pricing refuses nothing, so a refusal here is a broken read: a programming error, not a refusal.
    if (price.isFailure()) throw price.error;
    return price.data.lines;
  }

  async priceOf(listingId: string, stay: StayPriceAsk, code?: string): Promise<IResult<StayPrice>> {
    const answer = await this.prices.stayPrice(
      listingId,
      {
        guests: stay.guests,
        nights: stay.nights,
        checkIn: stay.checkIn,
        today: stay.today,
        nightsAmount: stay.nightsAmount,
        standing: { weeklyPercent: stay.discounts.weeklyPercent, monthlyPercent: stay.discounts.monthlyPercent },
      },
      code,
    );
    if (answer.isFailure()) {
      if (answer.error instanceof PricingPromotionCodeNotUsable) {
        return Result.fail(new PromotionCodeNotUsable({ code: code ?? '' }));
      }
      return answer;
    }
    return Result.ok({
      lines: answer.data.lines.map(line => ({ label: line.label, for: line.for, amount: line.amount })),
      code: answer.data.code,
    });
  }

  async useCode(listingId: string, code: string, context: ExecutionContext): Promise<IResult<unknown>> {
    const taken = await this.promotionCodes.takeUse(listingId, code);
    if (taken.isFailure()) {
      if (taken.error instanceof PricingPromotionCodeNotUsable)
        return Result.fail(new PromotionCodeNotUsable({ code }));
      return taken;
    }
    // The use is recorded in the booking's transaction, so its events are published from it (docs/adr/0045-promotion-codes.md).
    publishDomainEvents(taken.data, context);
    return Result.ok();
  }
}
