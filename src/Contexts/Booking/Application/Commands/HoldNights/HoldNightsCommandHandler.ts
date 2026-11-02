import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { stayPriceAsk, termsOfStay } from '@Contexts/Booking/Application/Commands/termsOfStay';
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';
import { HoldLimit } from '@Contexts/Booking/Domain/Hold/HoldLimit';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';
import { priceStay } from '@Contexts/Booking/Domain/Quote/Quote';
import { NotATraveller, QuoteOwnListing } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/**
 * A traveller holds the nights of a stay while they decide. The caller must be a traveller; the listing must be one they
 * see; the host does not hold its own listing. The stay is checked as a quote checks it, against the nights held by
 * anyone (`priceStay`), so a hold is refused for everything a quote would refuse. The traveller may hold at most three
 * stays at a time (`HoldLimit`). The nights are taken in the listing's calendar for `ttlSeconds` and the hold is saved,
 * in one transaction: the calendar's version refuses a second writer, and the base handler re-decides from a fresh read.
 */
export class HoldNightsCommandHandler extends CommandHandler<HoldNightsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly travellers: ITravellers,
    private readonly calendarQueries: IListingCalendarQueries,
    private readonly calendars: IListingCalendarRepository,
    private readonly holds: IHoldRepository,
    private readonly limit: HoldLimit,
    private readonly ttlSeconds: number,
    private readonly stayPrices: IStayPrices,
  ) {
    super();
  }

  async execute(event: HoldNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    if (!(await this.travellers.isTraveller(travellerId))) return Result.fail(new NotATraveller());

    const { listingId, checkIn, checkOut, guests } = event.payload;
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

    const at = new Date();
    const blockedNights = await this.calendarQueries.blockedNights(listingId, stay.data.from, stay.data.to, at);
    const priced = priceStay({
      listingId,
      stay: stay.data,
      guests,
      terms: termsOfStay(
        listing,
        nightlyPrices,
        await this.stayPrices.linesOf(listingId, stayPriceAsk({ listing, guests, stay: stay.data, nightlyPrices, at })),
      ),
      blockedNights,
      at,
    });
    if (priced.isFailure()) return priced;

    const room = await this.limit.check(travellerId, at);
    if (room.isFailure()) return room;

    const hold = Hold.place({ listingId, travellerId, stay: stay.data, guests, at, ttlSeconds: this.ttlSeconds });
    const calendar = (await this.calendars.findByListing(listingId)) ?? ListingCalendar.create({ listingId });
    const taken = calendar.holdNights(hold.id.value, travellerId, stay.data, hold.expiresAt, at);
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedHold = await this.holds.save(hold);
    if (savedHold.isFailure()) return savedHold;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(hold, context);
    return Result.ok({ id: hold.id.value });
  }
}
