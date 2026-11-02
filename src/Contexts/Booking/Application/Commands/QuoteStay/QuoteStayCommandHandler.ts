import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { stayPriceAsk, termsOfStay } from '@Contexts/Booking/Application/Commands/termsOfStay';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { NotATraveller, QuoteOwnListing } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/**
 * A traveller asks for a quote of a stay. The caller must be a traveller; the listing must be one the caller sees (a
 * listing a traveller does not see does not exist for them, so an unpublished one is not found); the host does not
 * quote its own listing. The terms are read once, frozen into the quote, and the quote is saved. Its validity runs
 * from now for `ttlSeconds`, a number the composition root gives.
 */
export class QuoteStayCommandHandler extends CommandHandler<QuoteStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly travellers: ITravellers,
    private readonly calendars: IListingCalendarQueries,
    private readonly quotes: IQuoteRepository,
    private readonly ttlSeconds: number,
    private readonly stayPrices: IStayPrices,
  ) {
    super();
  }

  async execute(event: QuoteStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    if (!(await this.travellers.isTraveller(travellerId))) return Result.fail(new NotATraveller());

    const { listingId, checkIn, checkOut, guests, code } = event.payload;
    const stay = NightRange.from({ from: checkIn, to: checkOut });
    if (stay.isFailure()) return stay;

    const listing = await this.listings.visibleTo(listingId, travellerId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));
    if (listing.hostId === travellerId) return Result.fail(new QuoteOwnListing({ listingId }));

    const nightlyPrices = await this.listings.visibleNightlyPrices(
      listingId,
      travellerId,
      stay.data.from,
      stay.data.to,
    );
    if (!nightlyPrices) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));

    // The traveller's own holds are not unavailable to them: a quote for nights they hold is theirs to give.
    const at = new Date();
    const blockedNights = await this.calendars.blockedNights(listingId, stay.data.from, stay.data.to, at, travellerId);
    const price = await this.stayPrices.priceOf(
      listingId,
      stayPriceAsk({ listing, guests, stay: stay.data, nightlyPrices, at }),
      code,
    );
    if (price.isFailure()) return price;

    const quote = Quote.create({
      listingId,
      travellerId,
      stay: stay.data,
      guests,
      terms: termsOfStay(listing, nightlyPrices, price.data.lines, price.data.code),
      blockedNights,
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (quote.isFailure()) return quote;

    const saved = await this.quotes.save(quote.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(quote.data, context);
    return Result.ok({ id: quote.data.id.value });
  }
}
