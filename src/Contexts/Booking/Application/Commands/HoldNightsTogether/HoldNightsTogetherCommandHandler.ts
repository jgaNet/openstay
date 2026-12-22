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
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';
import { HoldGroup } from '@Contexts/Booking/Domain/Hold/HoldGroup';
import { HoldingLimit } from '@Contexts/Booking/Domain/Hold/HoldingLimit';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { HoldNightsTogetherCommandEvent } from './HoldNightsTogetherCommandEvent';

/**
 * Holds the same nights for the caller in several listings at once, as one stay (the group-holds storm): all or none, in one decision
 * and one transaction. The group names one listing to ten, each once; each stay, in the order given, is checked exactly as HoldNights
 * checks one (its stay, its listing, its host, its nights and every rule a quote applies), and the first refusal, by its own name,
 * refuses the group with nothing held. The group is then one stay towards the three a traveller may hold. Each calendar takes its
 * listing's nights for the hold, every hold sharing the group's end, and the holds and the calendars are saved together. The result is
 * the group's id and the id of each hold, in the order of the stays.
 */
export class HoldNightsTogetherCommandHandler extends CommandHandler<HoldNightsTogetherCommandEvent> {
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

  async execute({ payload }: HoldNightsTogetherCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const at = this.clock();
    const group = HoldGroup.create({
      listingIds: payload.stays.map(each => each.listingId),
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (group.isFailure()) return group;

    if (!(await this.travellers.isTraveller(by.data.value))) return Result.fail(new NotATraveller());

    const placed: { hold: Hold; calendar: ListingCalendar }[] = [];
    for (const asked of payload.stays) {
      const stay = QuoteStay.create({ checkIn: payload.checkIn, checkOut: payload.checkOut, guests: asked.guests });
      if (stay.isFailure()) return stay;

      const listing = await this.listings.findById(asked.listingId);
      if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
      if (await this.suspended.isSuspended(listing.hostId)) return Result.fail(new HostSuspended());
      if (await this.demoHosts.isDemo(listing.hostId)) return Result.fail(new ExampleListing());
      const testMark = await testMarkRefusal(this.testers, listing.hostId, by.data.value);
      if (testMark) return Result.fail(testMark);

      const calendar =
        (await this.calendars.findByListing(listing.id)) ??
        ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });
      const hold = Hold.placeInGroup({
        groupId: group.data.id,
        expiresAt: group.data.expiresAt,
        listing,
        traveller: by.data,
        stay: stay.data,
        nightsFree: calendar.givesEveryNight(stay.data.nightList, at),
        at,
      });
      if (hold.isFailure()) return hold;
      placed.push({ hold: hold.data, calendar });
    }

    const admitted = await this.#limit.admitsAnotherStay(by.data, at);
    if (admitted.isFailure()) return admitted;

    for (const { hold, calendar } of placed) {
      const taken = HoldOnCalendar.takeNights(calendar, hold, at);
      if (taken.isFailure()) return taken;
    }
    for (const { hold, calendar } of placed) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
    }
    for (const { hold, calendar } of placed) {
      this.publishDomainEvents(calendar, context);
      this.publishDomainEvents(hold, context);
    }
    return Result.ok({ groupId: group.data.id, holdIds: placed.map(({ hold }) => hold.id) });
  }
}
