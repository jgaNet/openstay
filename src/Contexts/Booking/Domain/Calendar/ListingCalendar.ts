import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { NightsTaken, NotTheHostOfListing } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsReleasedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';

/**
 * A night a booking took, the booking that holds it, and when that hold ends. `holdUntil` is null once the booking is
 * confirmed; a request holds its nights until its time is up, and after that they are free (ADR 7, ADR 8).
 */
export interface TakenNight {
  night: string;
  bookingId: string;
  holdUntil: string | null;
}

/** What the database holds of a calendar, as it was last written. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blockedNights: string[];
  takenNights: TakenNight[];
  version: number;
}

interface Hold {
  bookingId: string;
  holdUntil: string | null;
}

/**
 * The nights of one listing that cannot be booked: the nights its host blocked, and the nights a booking holds. A night is
 * free unless it is one of those, and a request's hold ends when the request's time is up (ADR 8). A request for a stay is
 * given only if every night of it is free, and the nights it takes are recorded here with the booking that holds them, so
 * no night is ever held twice (ADR 7). A hold takes its nights under its own id, as a booking does, and ends the same way (ADR 24).
 *
 * Only the host of the listing blocks and frees nights, and the host cannot block a night a booking holds. Blocking a
 * night already blocked, or freeing one that is not, is accepted and changes nothing, and records nothing. The time is a
 * parameter with a default: the same nights at the same time give the same answer.
 */
export class ListingCalendar extends AggregateRoot {
  readonly listingId: string;
  #blocked: Set<string>;
  #taken: Map<string, Hold>;

  private constructor(id: Id, listingId: string, blocked: Set<string>, taken: Map<string, Hold>, version: number) {
    super(id, version);
    this.listingId = listingId;
    this.#blocked = blocked;
    this.#taken = taken;
  }

  /** The calendar of a listing that has none yet: every night free, and a new identity. */
  static create({ listingId }: { listingId: string }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), new Map(), 0);
  }

  /** Rebuilds a calendar from storage: records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Set(snapshot.blockedNights),
      new Map(
        snapshot.takenNights.map(({ night, bookingId, holdUntil }) => [night, { bookingId, holdUntil }] as const),
      ),
      snapshot.version,
    );
  }

  /** The blocked nights, in date order. */
  get blockedNights(): string[] {
    return [...this.#blocked].sort();
  }

  /** The nights bookings took, in date order, each with the booking that holds it and when that hold ends. */
  get takenNights(): TakenNight[] {
    return [...this.#taken]
      .map(([night, hold]) => ({ night, bookingId: hold.bookingId, holdUntil: hold.holdUntil }))
      .sort((a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0));
  }

  /** Blocks each night of the range; records NightsBlocked only if at least one of them was free before. */
  block({
    actorId,
    hostId,
    actsForHost = false,
    range,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    hostId: string;
    actsForHost?: boolean;
    range: NightRange;
    at?: string;
  }): IResult<unknown> {
    if (actorId !== hostId && !actsForHost) return Result.fail(new NotTheHostOfListing());

    const nights = range.nights();
    if (nights.some(night => this.held(night, at))) return Result.fail(new NightsTaken());
    if (nights.every(night => this.#blocked.has(night))) return Result.ok();

    nights.forEach(night => this.#blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.listingId, ...range.details }));
    return Result.ok();
  }

  /** Frees each night of the range; records NightsUnblocked only if at least one of them was blocked before. */
  unblock({
    actorId,
    hostId,
    actsForHost = false,
    range,
  }: {
    actorId: string;
    hostId: string;
    actsForHost?: boolean;
    range: NightRange;
  }): IResult<unknown> {
    if (actorId !== hostId && !actsForHost) return Result.fail(new NotTheHostOfListing());

    const nights = range.nights();
    if (!nights.some(night => this.#blocked.has(night))) return Result.ok();

    nights.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.listingId, ...range.details }));
    return Result.ok();
  }

  /**
   * Takes each night of the range for a booking, until `holdUntil` (null: for good). Refused, and nothing taken, when one of
   * the nights is blocked or held by a booking whose hold has not ended; a hold that has ended is free, and is taken over.
   * Records NightsTaken with the booking that holds them.
   */
  takeNights({
    bookingId,
    range,
    holdUntil,
    at = new Date().toISOString(),
  }: {
    bookingId: string;
    range: NightRange;
    holdUntil: string | null;
    at?: string;
  }): IResult<unknown> {
    const nights = range.nights();
    if (nights.some(night => this.#blocked.has(night) || this.held(night, at))) {
      return Result.fail(new NightsTaken());
    }

    nights.forEach(night => this.#taken.set(night, { bookingId, holdUntil }));
    this.record(NightsTakenEvent.set({ listingId: this.listingId, ...range.details, bookingId }));
    return Result.ok();
  }

  /**
   * Whether every night of the range can be taken at `at`: none is blocked, and none is held by a booking or a hold whose time
   * has not ended (ADR 7, ADR 8). The holds in `ownHoldIds` are the traveller's own, and their nights are free to that traveller
   * (ADR 24). Records nothing; the same answer `take` gives, asked before it (ADR 23).
   */
  free({ range, at, ownHoldIds = [] }: { range: NightRange; at: string; ownHoldIds?: string[] }): boolean {
    return range.nights().every(night => !this.#blocked.has(night) && !this.held(night, at, ownHoldIds));
  }

  /** The booking's request was accepted: the nights it holds are held for good. Records nothing: the nights were already its own. */
  settle({ bookingId }: { bookingId: string }): void {
    for (const [night, hold] of this.#taken) {
      if (hold.bookingId === bookingId) this.#taken.set(night, { bookingId, holdUntil: null });
    }
  }

  /**
   * Frees the nights of the range that this booking holds, and only those: a night another booking took since is not
   * touched. Records NightsReleased only if the booking held one of them.
   */
  releaseNights({ bookingId, range }: { bookingId: string; range: NightRange }): void {
    const released = range.nights().filter(night => this.#taken.get(night)?.bookingId === bookingId);
    if (released.length === 0) return;

    released.forEach(night => this.#taken.delete(night));
    this.record(NightsReleasedEvent.set({ listingId: this.listingId, ...range.details, bookingId }));
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      blockedNights: this.blockedNights,
      takenNights: this.takenNights,
      version: this.version,
    };
  }

  /**
   * Whether the night is held at `at`: taken by a booking or a hold whose time has not ended (ADR 8, ADR 24), and not by one of
   * the holds the asking traveller owns.
   */
  private held(night: string, at: string, ownHoldIds: string[] = []): boolean {
    const hold = this.#taken.get(night);
    if (!hold || ownHoldIds.includes(hold.bookingId)) return false;
    return hold.holdUntil === null || Date.parse(at) < Date.parse(hold.holdUntil);
  }
}
