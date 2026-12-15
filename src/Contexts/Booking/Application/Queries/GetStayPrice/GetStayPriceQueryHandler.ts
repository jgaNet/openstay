import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { cardFeeOfStay, stayPricesOf } from '@Contexts/Booking/Application/StayPricesOf';
import { pricedWithCode } from '@Contexts/Booking/Application/PromotionCodeTries';
import { IPromotionCodeMisses } from '@Contexts/Booking/Domain/Quote/Ports/IPromotionCodeMisses';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { HostSuspended } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { priceStay } from '@Contexts/Booking/Domain/Quote/StayPrice';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { StayPriceView, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { stayLines } from '@Contexts/Booking/Domain/Quote/Quote';

export type GetStayPriceQuery = {
  listingId: string;
  checkIn: unknown;
  checkOut: unknown;
  guests: unknown;
  children?: unknown;
  /** How many of the people received sleep, at an event venue; 0 when none (the event-venues storm). */
  sleepers?: unknown;
  code?: unknown;
};

/**
 * What a stay would cost, for anyone (ADR 102): the same figures a quote would carry at this moment, from the same ports —
 * the listing's terms, Pricing's lines and card fee, the calendar for the nights — and nothing kept. A listing nobody can see
 * is not found; a suspended host's, a stay the listing does not take, nights that are not free are refused by the rule's name,
 * as a quote refuses them. Whoever wants to book asks for a quote, signed in: this answer holds no terms. Wrong promotion codes are
 * bounded as a quote bounds them, a signed-in caller's on their own, every other caller's together (ADR 156).
 */
export class GetStayPriceQueryHandler extends QueryHandler<IListingTerms, GetStayPriceQuery, IResult<StayPriceView>> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly stayPrices: IStayPrices,
    private readonly suspended: ISuspendedHosts,
    private readonly clock: Clock,
    private readonly codeMisses: IPromotionCodeMisses,
  ) {
    super(listings);
  }

  async execute(query: GetStayPriceQuery, context: ExecutionContext): Promise<IResult<StayPriceView>> {
    const stay = QuoteStay.create(query);
    if (stay.isFailure()) return Result.fail(stay.error);
    const code = typeof query.code === 'string' && query.code ? query.code : null;

    const listing = await this.queries.findById(query.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (await this.suspended.isSuspended(listing.hostId)) return Result.fail(new HostSuspended());

    const at = this.clock();
    const calendar = await this.calendars.findByListing(listing.id);
    const nightsFree = calendar ? calendar.givesEveryNight(stay.data.nightList, at) : true;

    const by = context.auth?.subjectId ?? null;
    const priced = await pricedWithCode(this.codeMisses, { listingId: listing.id, by, at, code }, () =>
      stayPricesOf(
        this.stayPrices,
        listing,
        {
          nights: stay.data.nightList,
          checkIn: stay.data.checkIn,
          checkOut: stay.data.checkOut,
          guests: stay.data.guests,
          children: stay.data.children,
          sleepers: stay.data.sleepers,
          city: listing.city,
          touristTax: listing.touristTax,
        },
        at,
        code,
      ),
    );
    if (priced.isFailure()) return Result.fail(priced.error);

    // The card fee is stated on the other lines' total, as a quote has it passed on (feature 90).
    const total = totalOf(
      stayLines({ listing, stay: stay.data, prices: priced.data.lines, touristTax: priced.data.touristTax }),
    );
    const cardFee = await cardFeeOfStay(this.stayPrices, listing, total);
    if (cardFee.isFailure()) return Result.fail(cardFee.error);

    return priceStay({
      listing,
      stay: stay.data,
      nightsFree,
      prices: priced.data.lines,
      nightlyPrices: priced.data.nightlyPrices,
      promotionCode: priced.data.promotionCode,
      touristTax: priced.data.touristTax,
      cardFee: cardFee.data,
      at,
    });
  }
}
