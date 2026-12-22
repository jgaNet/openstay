import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { testMarkRefusal } from '@Contexts/Booking/Application/TestListings';
import { ExampleListing, HostSuspended } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldingLimit } from '@Contexts/Booking/Domain/Hold/HoldingLimit';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { HoldNightsCommandEvent } from './HoldNightsCommandEvent';

/**
 * Holds the nights of a stay for the caller for `ttlSeconds`. It is refused for everything a quote would refuse, the
 * nights counted as taken even when the caller already holds them, and beyond three holds still running. The calendar
 * takes the nights for the hold, free for its traveller only, and the hold is saved, in one transaction; the
 * calendar's version settles two travellers holding the same nights at once.
 */
export class HoldNightsCommandHandler extends CommandHandler<HoldNightsCommandEvent> {
  readonly #limit: HoldingLimit;

  constructor(
    private readonly listings: IListingTerms,
    private readonly travellers: ITravellers,
    private readonly calendars: IListingCalendarRepository,
    private readonly holds: IHoldRepository,
    private readonly ttlSeconds: number,
    private readonly suspended: ISuspendedHosts,
    private readonly demoHosts: IDemoHosts,
    private readonly clock: Clock,
    private readonly testers: ITesters,
  ) {
    super();
    this.#limit = new HoldingLimit(holds);
  }

  async execute({ payload }: HoldNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const stay = QuoteStay.create(payload);
    if (stay.isFailure()) return stay;

    if (!(await this.travellers.isTraveller(by.data.value))) return Result.fail(new NotATraveller());

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (await this.suspended.isSuspended(listing.hostId)) return Result.fail(new HostSuspended());
    if (await this.demoHosts.isDemo(listing.hostId)) return Result.fail(new ExampleListing());
    const testMark = await testMarkRefusal(this.testers, listing.hostId, by.data.value);
    if (testMark) return Result.fail(testMark);

    const at = this.clock();
    const calendar =
      (await this.calendars.findByListing(listing.id)) ??
      ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });

    const hold = await this.#limit.place({
      listing,
      traveller: by.data,
      stay: stay.data,
      nightsFree: calendar.givesEveryNight(stay.data.nightList, at),
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (hold.isFailure()) return hold;

    const taken = HoldOnCalendar.takeNights(calendar, hold.data, at);
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedHold = await this.holds.save(hold.data);
    if (savedHold.isFailure()) return savedHold;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(hold.data, context);
    return Result.ok({ id: hold.data.id });
  }
}
