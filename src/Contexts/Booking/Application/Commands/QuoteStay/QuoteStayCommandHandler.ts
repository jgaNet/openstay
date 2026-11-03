import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { withOwnNightPrices } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IQuotes } from '@Contexts/Booking/Application/Ports/IQuotes';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A traveller asks what a stay costs: the quote decides, from the listing's terms, the nights the calendar can give and
 * the traveller's role, and is given and kept as it was given. The quote's id is the operation's result. Its validity
 * is the composition root's (`QUOTE_TTL_SECONDS`, ADR 6).
 */
export class QuoteStayCommandHandler extends CommandHandler<QuoteStayCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
    private holds: IHolds,
    private travellers: ITravellers,
    private quotes: IQuotes,
    private stayPrices: IStayPrices,
    private ttlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: QuoteStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    // The price of each night comes with the terms (ADR 19); a range that is not one asks for no night's price.
    const range = NightRange.create({ from: payload.checkIn, to: payload.checkOut });
    const found = await this.terms.findListing(payload.listingId, range.isFailure() ? [] : range.data.nights());
    if (!found) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (range.isFailure()) return range;
    // A night its host priced one by one in Pricing takes that price over its season's (feature 45).
    const listing = withOwnNightPrices(found, await this.stayPrices.nightPricesOf(found.id, range.data.nights()));

    // The time is asked once, and given to every rule that depends on it (DOMAIN-NON-DETERMINISM).
    const at = new Date().toISOString();
    // The nights a traveller's own holds take are free to them (ADR 24); nobody else's are.
    const calendar = await this.calendars.load(listing.id);
    // A code the traveller gave is asked of Pricing as it is now: the quote refuses one that is unknown or has no use left (feature 43).
    const code = payload.code ?? null;
    const ownHoldIds = (await this.holds.findRunning(travellerId, at)).map(hold => hold._id.value);
    const quote = Quote.create({
      request: {
        travellerId,
        isTraveller: await this.travellers.isTraveller(travellerId),
        listing,
        range: range.data,
        guests: payload.guests,
        nightsFree: calendar?.free({ range: range.data, at, ownHoldIds }) ?? true,
        extraGuests: await this.stayPrices.extraGuestsOf(listing.id),
        lastMinute: await this.stayPrices.lastMinuteOf(listing.id),
        code,
        promotionCode: code === null ? null : await this.stayPrices.promotionCodeOf(listing.id, code),
      },
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (quote.isFailure()) return quote;

    const saved = await this.quotes.save(quote.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(quote.data, context);

    return Result.ok(quote.data._id.value);
  }
}
