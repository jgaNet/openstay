import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { CalendarSnapshot, TakenNight } from '@Contexts/Booking/Domain/ListingCalendar/DTOs';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { NightBlocked, NightIsBooked, NightTaken } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/ListingCalendar/Events/CalendarEvents';

/**
 * The calendar of one listing: which of its nights are blocked by its host, and which a booking took. A night is
 * free, blocked or taken, never two of them at once (docs/adr/0006-booking-and-the-nights-it-takes.md). The
 * calendar is what makes the rule "never the same night twice" one rule: a booking takes its nights here, in the
 * same write as the booking, and a second taking of a night is refused. Blocking a blocked night, or freeing a free
 * one, changes nothing and records nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #blocked: Set<string>;
  readonly #taken: Map<string, string>;

  private constructor({
    id,
    version,
    listingId,
    blocked,
    taken,
  }: {
    id: Id;
    version: number;
    listingId: string;
    blocked: string[];
    taken: TakenNight[];
  }) {
    super(id, version);
    this.#listingId = listingId;
    this.#blocked = new Set(blocked);
    this.#taken = new Map(taken.map(({ night, bookingId }) => [night, bookingId]));
  }

  /**
   * A calendar for a listing that has none yet, with no night blocked or taken; its Id is generated here. Its creation
   * is no fact of the business, so nothing is recorded: the nights blocked, freed and taken are the facts.
   */
  static create({ listingId }: { listingId: string }): ListingCalendar {
    return new ListingCalendar({ id: Id.generate(), version: 0, listingId, blocked: [], taken: [] });
  }

  /** Rebuilds a calendar from storage. Records nothing. */
  static fromSnapshot(snapshot: CalendarSnapshot): ListingCalendar {
    return new ListingCalendar({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      blocked: snapshot.blockedNights,
      taken: snapshot.takenNights,
    });
  }

  toSnapshot(): CalendarSnapshot {
    return {
      id: this.id.value,
      listingId: this.#listingId,
      blockedNights: [...this.#blocked].sort(),
      takenNights: [...this.#taken]
        .map(([night, bookingId]) => ({ night, bookingId }))
        .sort((a, b) => a.night.localeCompare(b.night)),
      version: this.version,
    };
  }

  /** Blocks the nights of the range that are free; the ones already blocked stay as they are. A booked night refuses it. */
  blockNights(range: NightRange): IResult {
    const booked = range.nights.find(night => this.#taken.has(night));
    if (booked !== undefined) return Result.fail(new NightIsBooked({ night: booked }));

    const nights = range.nights.filter(night => !this.#blocked.has(night));
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.#listingId, nights }));
    return Result.ok();
  }

  /** Frees the nights of the range that are blocked; the ones already free stay as they are. */
  unblockNights(range: NightRange): IResult {
    const nights = range.nights.filter(night => this.#blocked.has(night));
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.#listingId, nights }));
    return Result.ok();
  }

  /**
   * A booking takes every night of its stay, or none: a night the host blocked, or one a booking took, refuses the
   * whole stay, named by its first such night.
   */
  takeNights(bookingId: string, stay: NightRange): IResult {
    const blocked = stay.nights.find(night => this.#blocked.has(night));
    if (blocked !== undefined) return Result.fail(new NightBlocked({ night: blocked }));

    const taken = stay.nights.find(night => this.#taken.has(night));
    if (taken !== undefined) return Result.fail(new NightTaken({ night: taken }));

    const nights = [...stay.nights];
    nights.forEach(night => this.#taken.set(night, bookingId));
    this.record(NightsTakenEvent.set({ listingId: this.#listingId, bookingId, nights }));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get listingId(): string {
    return this.#listingId;
  }
}
