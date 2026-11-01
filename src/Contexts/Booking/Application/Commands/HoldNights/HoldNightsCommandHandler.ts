import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { HoldLimit } from '@Contexts/Booking/Domain/Hold/HoldLimit';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A traveller holds the nights of a stay while deciding (ADR 24). The rules are the quote's: a hold is refused for everything a
 * quote would refuse, the traveller's own holds leaving their nights free to them. The limit of three running holds is checked
 * first, then the calendar takes the nights under the hold's id, and the hold and the calendar are saved in the same transaction.
 * The hold's id is the operation's result.
 */
export class HoldNightsCommandHandler extends CommandHandler<HoldNightsCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
    private travellers: ITravellers,
    private holds: IHolds,
    private ttlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: HoldNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    const range = NightRange.create({ from: payload.checkIn, to: payload.checkOut });
    const listing = await this.terms.findListing(payload.listingId, range.isFailure() ? [] : range.data.nights());
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (range.isFailure()) return range;

    // The time is asked once, and given to every rule that depends on it (DOMAIN-NON-DETERMINISM).
    const at = new Date().toISOString();
    const limit = HoldLimit.check(await this.holds.countRunningOf(travellerId, at));
    if (limit.isFailure()) return limit;

    const calendar = (await this.calendars.load(listing.id)) ?? ListingCalendar.create({ listingId: listing.id });
    const ownHoldIds = (await this.holds.findRunning(travellerId, at)).map(hold => hold._id.value);
    const refused = Quote.refusalOf(
      {
        travellerId,
        isTraveller: await this.travellers.isTraveller(travellerId),
        listing,
        range: range.data,
        guests: payload.guests,
        nightsFree: calendar.free({ range: range.data, at, ownHoldIds }),
      },
      at,
    );
    if (refused.isFailure()) return refused;

    const hold = Hold.start({
      travellerId,
      listingId: listing.id,
      stay: range.data,
      guests: payload.guests,
      ttlSeconds: this.ttlSeconds,
      at,
    });
    const taken = HoldOnCalendar.place({ hold, calendar, at });
    if (taken.isFailure()) return taken;

    const savedHold = await this.holds.save(hold);
    if (savedHold.isFailure()) return savedHold;
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    this.publishDomainEvents(hold, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok(hold._id.value);
  }
}
