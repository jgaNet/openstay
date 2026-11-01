import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { CalendarSnapshot, TakenNight } from '@Contexts/Booking/Domain/ListingCalendar/DTOs';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { NightBlocked, NightIsBooked, NightTaken } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsReleasedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/ListingCalendar/Events/CalendarEvents';

/**
 * Who took a night, and until when: a confirmed booking's night has no end; a request's night is held until `heldUntil`.
 * A night a hold holds names the traveller who holds it in `holderId`, so that their own booking may take it.
 */
interface Taking {
  bookingId: string;
  heldUntil?: Date;
  holderId?: string;
}

/**
 * The calendar of one listing: which of its nights are blocked by its host, and which a booking took. A night is
 * free, blocked or taken, never two of them at once (docs/adr/0006-booking-and-the-nights-it-takes.md). A night a
 * request holds is taken until the request's hold ends; from then on it is free, whether or not its booking has been
 * released yet (docs/adr/0007-requests-and-the-nights-they-hold.md). The calendar is what makes the rule "never the same
 * night twice" one rule: a booking takes its nights here, in the same write as the booking, and a second taking of a
 * night is refused. Blocking a blocked night, or freeing a free one, changes nothing and records nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #blocked: Set<string>;
  readonly #taken: Map<string, Taking>;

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
    this.#taken = new Map(
      taken.map(({ night, bookingId, heldUntil, holderId }) => [
        night,
        { bookingId, heldUntil: heldUntil ? new Date(heldUntil) : undefined, holderId },
      ]),
    );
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
        .map(([night, { bookingId, heldUntil, holderId }]) => ({
          night,
          bookingId,
          heldUntil: heldUntil?.toISOString(),
          holderId,
        }))
        .sort((a, b) => a.night.localeCompare(b.night)),
      version: this.version,
    };
  }

  /**
   * Blocks the nights of the range that are free at `at`; the ones already blocked stay as they are. A night a booking
   * holds refuses it; a night whose request hold has ended is free, and the stale hold is dropped with the block.
   */
  blockNights(range: NightRange, at: Date = new Date()): IResult {
    const booked = range.nights.find(night => this.holds(night, at));
    if (booked !== undefined) return Result.fail(new NightIsBooked({ night: booked }));

    const nights = range.nights.filter(night => !this.#blocked.has(night));
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#taken.delete(night));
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
   * A booking takes every night of its stay, or none: a night the host blocked, or one a booking holds at `at`, refuses
   * the whole stay, named by its first such night. A night whose request hold has ended by `at` is free, and is taken.
   * `heldUntil` is given for a request, so that its nights are free again at its expiry without anyone releasing them.
   */
  takeNights(bookingId: string, stay: NightRange, at: Date = new Date(), heldUntil?: Date, by?: string): IResult {
    const free = this.checkFree(stay, at, by);
    if (free.isFailure()) return free;

    stay.nights.forEach(night => this.#taken.set(night, { bookingId, heldUntil }));
    this.record(NightsTakenEvent.set({ listingId: this.#listingId, bookingId, nights: [...stay.nights] }));
    return Result.ok();
  }

  /**
   * A traveller's hold takes the nights of its stay until `expiresAt`, for the traveller who holds them. A night the host
   * blocked, or one a booking or another hold holds at `at`, refuses the whole stay, named by its first such night; the
   * traveller's own holds refuse it too, so one traveller's holds never overlap. The nights are taken under the hold's id,
   * and NightsTaken names them (docs/adr/0021-holds-and-the-nights-they-hold.md).
   */
  holdNights(holdId: string, travellerId: string, stay: NightRange, expiresAt: Date, at: Date = new Date()): IResult {
    const free = this.checkFree(stay, at, undefined);
    if (free.isFailure()) return free;

    stay.nights.forEach(night =>
      this.#taken.set(night, { bookingId: holdId, heldUntil: expiresAt, holderId: travellerId }),
    );
    this.record(NightsTakenEvent.set({ listingId: this.#listingId, bookingId: holdId, nights: [...stay.nights] }));
    return Result.ok();
  }

  /**
   * The checks every taking of a stay's nights passes: none of them blocked by the host, and none held at `at` for anyone
   * but `by`. `by` is the traveller booking the stay: a night held by a hold of that traveller does not refuse it, and
   * is taken from the hold, which the caller ends. A refusal names the first such night.
   */
  private checkFree(stay: NightRange, at: Date, by: string | undefined): IResult {
    const blocked = stay.nights.find(night => this.#blocked.has(night));
    if (blocked !== undefined) return Result.fail(new NightBlocked({ night: blocked }));

    const taken = stay.nights.find(night => this.holds(night, at, by));
    if (taken !== undefined) return Result.fail(new NightTaken({ night: taken }));

    return Result.ok();
  }

  /**
   * The nights a booking holds are freed: a declined or an expired request gives its nights back. Only the nights that
   * booking still holds are freed, and only they are named; a booking that holds none records nothing.
   */
  releaseNights(bookingId: string): IResult {
    const nights = [...this.#taken].filter(([, taking]) => taking.bookingId === bookingId).map(([night]) => night);
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#taken.delete(night));
    this.record(NightsReleasedEvent.set({ listingId: this.#listingId, bookingId, nights }));
    return Result.ok();
  }

  /**
   * A confirmed booking moves to a new stay, as one write: the nights it held and the new stay does not keep are freed
   * (NightsReleased, naming only them), and the nights of the new stay it did not hold are taken (NightsTaken, naming only
   * them). The nights it keeps stay its own, whatever the calendar says of them. The new nights are checked as
   * `takeNights` checks them: a night the host blocked, or one another booking holds at `at`, refuses the change, named by
   * its first such night, and nothing is changed.
   */
  changeNights(bookingId: string, stay: NightRange, at: Date = new Date()): IResult {
    const keeps = new Set(stay.nights);
    const freed = [...this.#taken]
      .filter(([night, taking]) => taking.bookingId === bookingId && !keeps.has(night))
      .map(([night]) => night);
    const added = stay.nights.filter(night => this.#taken.get(night)?.bookingId !== bookingId);

    const blocked = added.find(night => this.#blocked.has(night));
    if (blocked !== undefined) return Result.fail(new NightBlocked({ night: blocked }));
    const taken = added.find(night => this.holds(night, at));
    if (taken !== undefined) return Result.fail(new NightTaken({ night: taken }));

    if (freed.length > 0) {
      freed.forEach(night => this.#taken.delete(night));
      this.record(NightsReleasedEvent.set({ listingId: this.#listingId, bookingId, nights: freed }));
    }
    if (added.length > 0) {
      added.forEach(night => this.#taken.set(night, { bookingId }));
      this.record(NightsTakenEvent.set({ listingId: this.#listingId, bookingId, nights: added }));
    }
    return Result.ok();
  }

  /**
   * The nights of the range that a stay of this booking could not take at `at`: blocked by the host, or held by another
   * booking. The nights this booking holds are not among them, so a booking may move to a stay that overlaps its own.
   */
  unavailableFor(bookingId: string, stay: NightRange, at: Date = new Date()): string[] {
    return stay.nights.filter(
      night => this.#blocked.has(night) || (this.#taken.get(night)?.bookingId !== bookingId && this.holds(night, at)),
    );
  }

  get id(): Id {
    return this._id;
  }

  get listingId(): string {
    return this.#listingId;
  }

  /**
   * Whether a night is held at `at` for anyone but `by`: taken, not by a request or a hold whose time has ended, and not
   * by a hold of the traveller `by`.
   */
  private holds(night: string, at: Date, by?: string): boolean {
    const taking = this.#taken.get(night);
    if (!taking) return false;
    if (by !== undefined && taking.holderId === by) return false;
    return taking.heldUntil === undefined || at.getTime() < taking.heldUntil.getTime();
  }
}
