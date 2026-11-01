import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightsBooked, NotTheListingHost } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsReleasedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { day } from '@Contexts/Booking/Domain/Calendar/Nights';
import { NightsNotAvailable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/**
 * A night a booking took, and which booking took it; a request holds it only until `heldUntil`, after
 * which the night is free again whether or not anyone has written the request down as expired.
 */
export interface BookedNight {
  night: string;
  bookingId: string;
  heldUntil: string | null;
}

type Taken = { bookingId: string; heldUntil: string | null };

/** What the repository stores of a calendar, and rebuilds it from. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blocked: string[];
  booked: BookedNight[];
  version: number;
}

/**
 * The nights of one listing that cannot be given (storm hot spot): the ones its host blocked and the
 * ones bookings took, so that a night is never given twice by one rule; it holds only which booking
 * took which night, never the bookings (storm book-instantly). Only the listing's host — whom Booking
 * reads from the listing's terms — blocks and frees, never a booked night. Blocking a night already
 * blocked and freeing one that is not are accepted and change nothing.
 */
export class ListingCalendar extends AggregateRoot {
  private constructor(
    id: Id,
    readonly listingId: string,
    private readonly _blocked: Set<string>,
    private readonly _booked: Map<string, Taken>,
    version: number,
  ) {
    super(id, version);
  }

  /** A listing's calendar before its host first touches it: every night free. Opening it is no fact. */
  static open(listingId: string): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), new Map(), 0);
  }

  get blocked(): string[] {
    return [...this._blocked].sort();
  }

  get booked(): BookedNight[] {
    return [...this._booked.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([night, { bookingId, heldUntil }]) => ({ night, bookingId, heldUntil }));
  }

  /** Taken by a booking at that time: a confirmed one, or a request whose time has not passed. */
  private isTakenAt(night: string, now: Date): boolean {
    const taken = this._booked.get(night);
    return !!taken && (taken.heldUntil === null || now.getTime() < new Date(taken.heldUntil).getTime());
  }

  /**
   * The booking takes these nights, every one or none: refused when one of them is blocked or taken
   * already — the second of two travellers, re-decided from a fresh read after losing the race. A
   * request holds them until `heldUntil`; a night a request held past its time is free to take.
   */
  take(
    nights: string[],
    bookingId: string,
    { heldUntil = null, now = new Date() }: { heldUntil?: Date | null; now?: Date } = {},
  ): IResult<void> {
    const unavailable = nights.filter(night => this._blocked.has(night) || this.isTakenAt(night, now));
    if (unavailable.length > 0) return Result.fail(new NightsNotAvailable(this.listingId, unavailable));
    const until = heldUntil?.toISOString() ?? null;
    nights.forEach(night => this._booked.set(night, { bookingId, heldUntil: until }));
    this.record(NightsTakenEvent.set({ listingId: this.listingId, bookingId, nights: [...nights] }));
    return Result.ok();
  }

  /**
   * The nights a request held become the booking's for good: its host accepted it in time. Refused when
   * one of them is no longer held by it — taken by another booking once its time had passed.
   */
  keep(nights: string[], bookingId: string): IResult<void> {
    const lost = nights.filter(night => this._booked.get(night)?.bookingId !== bookingId);
    if (lost.length > 0) return Result.fail(new NightsNotAvailable(this.listingId, lost));
    nights.forEach(night => this._booked.set(night, { bookingId, heldUntil: null }));
    return Result.ok();
  }

  /** The nights this booking still holds are free again: its request was declined or expired. */
  release(bookingId: string): IResult<void> {
    const nights = this.booked.filter(taken => taken.bookingId === bookingId).map(({ night }) => night);
    if (nights.length === 0) return Result.ok();
    nights.forEach(night => this._booked.delete(night));
    this.record(NightsReleasedEvent.set({ listingId: this.listingId, bookingId, nights }));
    return Result.ok();
  }

  block({ from, to }: { from: unknown; to: unknown }, by: Id, host: Id, now: Date = new Date()): IResult<void> {
    const range = this.rangeFor(from, to, by, host);
    if (range.isFailure()) return range;

    const booked = range.data.nights.filter(night => this.isTakenAt(night, now));
    if (booked.length > 0) return Result.fail(new NightsBooked(this.listingId, booked));
    // A night a request held past its time is free: blocking it ends the hold.
    range.data.nights.filter(night => this._booked.has(night)).forEach(night => this._booked.delete(night));
    const nights = range.data.nights.filter(night => !this._blocked.has(night));
    if (nights.length === 0) return Result.ok();
    nights.forEach(night => this._blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.listingId, ...range.data.value, nights }));
    return Result.ok();
  }

  unblock({ from, to }: { from: unknown; to: unknown }, by: Id, host: Id): IResult<void> {
    const range = this.rangeFor(from, to, by, host);
    if (range.isFailure()) return range;

    const nights = range.data.nights.filter(night => this._blocked.has(night));
    if (nights.length === 0) return Result.ok();
    nights.forEach(night => this._blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.listingId, ...range.data.value, nights }));
    return Result.ok();
  }

  private rangeFor(from: unknown, to: unknown, by: Id, host: Id): IResult<NightRange> {
    if (!by.equals(host)) return Result.fail(new NotTheListingHost(this.listingId));
    return NightRange.create(from, to);
  }

  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    const booked = snapshot.booked ?? [];
    const valid =
      snapshot.blocked.every(night => day(night) !== null) &&
      booked.every(
        ({ night, bookingId, heldUntil }) =>
          day(night) !== null && !!bookingId && (heldUntil === null || !Number.isNaN(Date.parse(heldUntil))),
      );
    if (!snapshot.id || !snapshot.listingId || !valid) throw new Error(`Corrupted calendar snapshot ${snapshot.id}`);
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Set(snapshot.blocked),
      new Map(booked.map(({ night, bookingId, heldUntil }) => [night, { bookingId, heldUntil: heldUntil ?? null }])),
      snapshot.version,
    );
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      blocked: this.blocked,
      booked: this.booked,
      version: this.version,
    };
  }
}
