import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { HoldNotRunning } from '@Contexts/Booking/Domain/Hold/HoldExceptions';
import { HoldReleasedEvent, HoldUsedEvent, NightsHeldEvent } from '@Contexts/Booking/Domain/Hold/Events/HoldEvents';

export type HoldStatus = 'running' | 'released' | 'used';

/** What the database holds of a hold, as it was last written. */
export interface HoldSnapshot {
  id: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
  status: HoldStatus;
  version: number;
}

/**
 * A traveller holds the nights of a stay while deciding, for a time (ADR 24). The nights are taken in the listing's calendar
 * under the hold's id, like a request's, until `expiresAt`; a hold past its time is over, and its nights are free without any
 * sweep. A hold ends once: released by its traveller, or used up by a booking of the traveller that shares one of its nights.
 *
 * The hold is created from a stay the quote's rules accept (the handler decides those); the aggregate decides only its own
 * ends. The time is a parameter with a default, so the same hold at the same moment answers the same.
 */
export class Hold extends AggregateRoot {
  readonly travellerId: string;
  readonly listingId: string;
  readonly stay: NightRange;
  readonly guests: number;
  readonly expiresAt: string;
  #status: HoldStatus;

  private constructor(
    id: Id,
    state: Omit<HoldSnapshot, 'id' | 'version' | 'checkIn' | 'checkOut'> & { stay: NightRange },
    version: number,
  ) {
    super(id, version);
    this.travellerId = state.travellerId;
    this.listingId = state.listingId;
    this.stay = state.stay;
    this.guests = state.guests;
    this.expiresAt = state.expiresAt;
    this.#status = state.status;
  }

  /** A new hold of a stay, running until `ttlSeconds` after `at`. Records NightsHeld: the nights it takes are known from now. */
  static start({
    travellerId,
    listingId,
    stay,
    guests,
    ttlSeconds,
    at = new Date().toISOString(),
  }: {
    travellerId: string;
    listingId: string;
    stay: NightRange;
    guests: number;
    ttlSeconds: number;
    at?: string;
  }): Hold {
    const expiresAt = new Date(Date.parse(at) + ttlSeconds * 1000).toISOString();
    const hold = new Hold(Id.generate(), { travellerId, listingId, stay, guests, expiresAt, status: 'running' }, 0);
    hold.record(
      NightsHeldEvent.set({
        holdId: hold._id.value,
        listingId,
        travellerId,
        ...stay.details,
        expiresAt,
      }),
    );
    return hold;
  }

  /** Rebuilds a hold from storage: records nothing. */
  static fromSnapshot(snapshot: HoldSnapshot): Hold {
    const stay = NightRange.create({ from: snapshot.checkIn, to: snapshot.checkOut });
    if (stay.isFailure()) throw new Error(`A stored hold has no valid stay: ${snapshot.id}`);
    return new Hold(
      new Id(snapshot.id),
      {
        travellerId: snapshot.travellerId,
        listingId: snapshot.listingId,
        stay: stay.data,
        guests: snapshot.guests,
        expiresAt: snapshot.expiresAt,
        status: snapshot.status,
      },
      snapshot.version,
    );
  }

  get status(): HoldStatus {
    return this.#status;
  }

  /** Whether the hold still holds its nights at `at`: running, and its time not yet passed. */
  isRunning(at: string): boolean {
    return this.status === 'running' && Date.parse(at) < Date.parse(this.expiresAt);
  }

  /** Whether the hold and the range share a night. */
  overlaps(range: NightRange): boolean {
    const mine = new Set(this.stay.nights());
    return range.nights().some(night => mine.has(night));
  }

  /** The traveller gives the hold up while it runs: records HoldReleased. A hold that is over cannot be released. */
  release({ at }: { at: string }): IResult<unknown> {
    if (!this.isRunning(at)) return Result.fail(new HoldNotRunning());
    this.#status = 'released';
    this.record(
      HoldReleasedEvent.set({ holdId: this._id.value, listingId: this.listingId, travellerId: this.travellerId }),
    );
    return Result.ok();
  }

  /** A booking of the traveller took a night of this hold: the hold is used up, and records HoldUsed. */
  use({ at }: { at: string }): IResult<unknown> {
    if (!this.isRunning(at)) return Result.fail(new HoldNotRunning());
    this.#status = 'used';
    this.record(
      HoldUsedEvent.set({ holdId: this._id.value, listingId: this.listingId, travellerId: this.travellerId }),
    );
    return Result.ok();
  }

  toSnapshot(): HoldSnapshot {
    return {
      id: this._id.value,
      travellerId: this.travellerId,
      listingId: this.listingId,
      checkIn: this.stay.details.from,
      checkOut: this.stay.details.to,
      guests: this.guests,
      expiresAt: this.expiresAt,
      status: this.status,
      version: this.version,
    };
  }
}
