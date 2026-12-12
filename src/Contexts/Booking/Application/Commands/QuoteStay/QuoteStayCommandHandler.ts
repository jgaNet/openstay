import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { passCardFee } from '@Contexts/Booking/Application/PassCardFee';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { stayPricesOf } from '@Contexts/Booking/Application/StayPricesOf';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ExampleListing, HostSuspended } from '@Contexts/Booking/Domain/Booking/BookingExceptions';

import { QuoteStayCommandEvent } from './QuoteStayCommandEvent';

/**
 * Gives a traveller a quote for a stay at a listing, with a promotion code of the listing when one is given (ADR 47). The caller must be a traveller (Accounts' answer, through a port);
 * the listing's terms and its calendar are read, and the quote decides the rest. The quote is saved once, and its
 * answer is its id, which the caller follows to the quote.
 */
export class QuoteStayCommandHandler extends CommandHandler<QuoteStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly travellers: ITravellers,
    private readonly calendars: IListingCalendarRepository,
    private readonly quotes: IQuoteRepository,
    private readonly ttlSeconds: number,
    private readonly stayPrices: IStayPrices,
    private readonly suspended: ISuspendedHosts,
    private readonly demoHosts: IDemoHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: QuoteStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const stay = QuoteStay.create(payload);
    if (stay.isFailure()) return stay;

    if (!(await this.travellers.isTraveller(by.data.value))) return Result.fail(new NotATraveller());

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (await this.suspended.isSuspended(listing.hostId)) return Result.fail(new HostSuspended());
    if (await this.demoHosts.isDemo(listing.hostId)) return Result.fail(new ExampleListing());

    const at = this.clock();
    const calendar = await this.calendars.findByListing(payload.listingId);
    // The nights the caller's own hold keeps are free for them, and for them only.
    const nightsFree = calendar ? calendar.givesEveryNight(stay.data.nightList, at, { for: by.data }) : true;

    const priced = await stayPricesOf(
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
      payload.code ?? null,
    );
    if (priced.isFailure()) return priced;

    const quote = Quote.create({
      listing,
      traveller: by.data,
      stay: stay.data,
      nightsFree,
      prices: priced.data.lines,
      nightlyPrices: priced.data.nightlyPrices,
      promotionCode: priced.data.promotionCode,
      touristTax: priced.data.touristTax,
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (quote.isFailure()) return quote;

    const passed = await passCardFee(quote.data, listing, this.stayPrices);
    if (passed.isFailure()) return passed;

    const saved = await this.quotes.save(quote.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(quote.data, context);
    return Result.ok({ id: quote.data._id.value });
  }
}
