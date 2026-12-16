import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IOutsideCalendars } from '@Contexts/Booking/Application/Ports/IOutsideCalendars';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { SyncOutsideCalendarsCommandEvent } from './SyncOutsideCalendarsCommandEvent';

/** What each address answered: the body, or null when the fetch failed. */
type Answers = Map<string, string | null>;

/** How many outside calendars are fetched at the same time (ADR 157): the sweep reads them a few at a time, never all at once. */
export const PARALLEL_FETCHES = 5;

/**
 * Fetches every outside calendar the listings follow, five at a time (ADR 157), and hands each answer to its listing's calendar, which
 * reads it and makes its nights follow it; a fetch that failed changes nothing but the time of the last fetch (feature 96).
 *
 * The addresses are fetched before the transaction opens, when the command is handled: a fetch may take 10 seconds, and
 * the write turn is not held while the outside answers. The transaction then reads the calendars afresh and applies the
 * answers; an address linked since was not fetched, and waits for the next run. The calendars are saved in one
 * transaction: a second server's sweep that wrote first is a conflict, and this run is re-decided on what it wrote, with the
 * same answers, so that two servers end where one would.
 */
export class SyncOutsideCalendarsCommandHandler extends CommandHandler<SyncOutsideCalendarsCommandEvent> {
  readonly #answers = new WeakMap<SyncOutsideCalendarsCommandEvent, Answers>();

  constructor(
    private readonly calendars: IListingCalendarRepository,
    private readonly outside: IOutsideCalendars,
    private readonly clock: Clock,
  ) {
    super();
  }

  async handle(
    operation: IOperation<SyncOutsideCalendarsCommandEvent>,
  ): Promise<IOperation<SyncOutsideCalendarsCommandEvent>> {
    this.#answers.set(operation.event, await this.fetchAll());
    try {
      return await super.handle(operation);
    } finally {
      this.#answers.delete(operation.event);
    }
  }

  async execute(event: SyncOutsideCalendarsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const answers = this.#answers.get(event) ?? (await this.fetchAll());
    const at = this.clock();

    const calendars = await this.following();
    for (const calendar of calendars) {
      for (const url of calendar.outsideCalendarUrls) {
        if (answers.has(url)) calendar.syncOutsideCalendar(url, answers.get(url) ?? null, at);
      }
    }

    // The conflicts are recognised once the nights follow the answers, and announced once each, ever (feature 97).
    for (const calendar of calendars) calendar.recogniseConflicts();

    for (const calendar of calendars) {
      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
    }
    for (const calendar of calendars) this.publishDomainEvents(calendar, context);
    return Result.ok({ calendars: answers.size });
  }

  /** The calendars that follow at least one outside calendar. */
  private async following(): Promise<ListingCalendar[]> {
    const calendars: ListingCalendar[] = [];
    for (const listingId of await this.calendars.listingsWithOutsideCalendars()) {
      const calendar = await this.calendars.findByListing(listingId);
      if (calendar) calendars.push(calendar);
    }
    return calendars;
  }

  /** Every address some listing follows, fetched once each, `PARALLEL_FETCHES` at a time. */
  private async fetchAll(): Promise<Answers> {
    const urls = [...new Set((await this.following()).flatMap(calendar => calendar.outsideCalendarUrls))];
    const bodies: (string | null)[] = new Array(urls.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < urls.length) {
        const index = next++;
        bodies[index] = await this.outside.nightsHeldAt(urls[index]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_FETCHES, urls.length) }, worker));
    return new Map(urls.map((url, i) => [url, bodies[i]]));
  }
}
