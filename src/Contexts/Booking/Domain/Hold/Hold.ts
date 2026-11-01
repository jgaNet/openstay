import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { HoldNotRunning } from '@Contexts/Booking/Domain/Hold/HoldExceptions';
import { HoldReleasedEvent, HoldUsedEvent, NightsHeldEvent } from '@Contexts/Booking/Domain/Hold/Events/HoldEvents';

/** Where a hold stands: running until it is released, used by a booking, or its time passes. */
export const HoldStatus = {
  HELD: 'held',
  RELEASED: 'released',
  USED: 'used',
} as const;
export type HoldStatus = (typeof HoldStatus)[keyof typeof HoldStatus];

/** A hold as it is stored: plain values, and the moment it runs out. */
export interface HoldSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
  status: HoldStatus;
  version: number;
}

/**
 * A traveller's hold of the nights of a stay, while they decide. The nights are taken in the listing's calendar for as
 * long as the hold runs (docs/adr/0021-holds-and-the-nights-they-hold.md); the hold itself says who holds them, for what
 * stay and until when, and how it ended. A hold is running while it is `held` and its time has not passed.
 */
export class Hold extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: string;
  readonly #stay: NightRange;
  readonly #guests: number;
  readonly #expiresAt: Date;
  #status: HoldStatus;

  private constructor(fields: {
    id: Id;
    version: number;
    listingId: string;
    travellerId: string;
    stay: NightRange;
    guests: number;
    expiresAt: Date;
    status: HoldStatus;
  }) {
    super(fields.id, fields.version);
    this.#listingId = fields.listingId;
    this.#travellerId = fields.travellerId;
    this.#stay = fields.stay;
    this.#guests = fields.guests;
    this.#expiresAt = fields.expiresAt;
    this.#status = fields.status;
  }

  /**
   * Holds the nights of a stay from `at` for `ttlSeconds`. Its Id is generated here, and the hold is recorded. The stay
   * must already be one a quote would give: the handler checks that, and the nights are taken in the calendar.
   */
  static place({
    listingId,
    travellerId,
    stay,
    guests,
    at = new Date(),
    ttlSeconds,
  }: {
    listingId: string;
    travellerId: string;
    stay: NightRange;
    guests: number;
    at?: Date;
    ttlSeconds: number;
  }): Hold {
    const expiresAt = new Date(at.getTime() + ttlSeconds * 1000);
    const hold = new Hold({
      id: Id.generate(),
      version: 0,
      listingId,
      travellerId,
      stay,
      guests,
      expiresAt,
      status: HoldStatus.HELD,
    });
    hold.record(
      NightsHeldEvent.set({
        ...hold.facts(),
        guests,
        expiresAt: expiresAt.toISOString(),
      }),
    );
    return hold;
  }

  /** Rebuilds a hold from storage. Records nothing; corrupted storage is a programming error, so it throws. */
  static fromSnapshot(snapshot: HoldSnapshot): Hold {
    const stay = NightRange.from({ from: snapshot.checkIn, to: snapshot.checkOut });
    if (stay.isFailure()) throw stay.error;

    return new Hold({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      travellerId: snapshot.travellerId,
      stay: stay.data,
      guests: snapshot.guests,
      expiresAt: new Date(snapshot.expiresAt),
      status: snapshot.status,
    });
  }

  toSnapshot(): HoldSnapshot {
    return {
      id: this.id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
      guests: this.#guests,
      expiresAt: this.#expiresAt.toISOString(),
      status: this.#status,
      version: this.version,
    };
  }

  /** The traveller releases the nights while the hold runs. A hold that ended is refused, named. */
  release(at: Date = new Date()): IResult {
    if (!this.running(at)) return Result.fail(new HoldNotRunning({ holdId: this.id.value }));

    this.#status = HoldStatus.RELEASED;
    this.record(HoldReleasedEvent.set(this.facts()));
    return Result.ok();
  }

  /** A booking of the holder shares a night with the hold: the hold is used up while it runs. */
  use(bookingId: string, at: Date = new Date()): IResult {
    if (!this.running(at)) return Result.fail(new HoldNotRunning({ holdId: this.id.value }));

    this.#status = HoldStatus.USED;
    this.record(HoldUsedEvent.set({ ...this.facts(), bookingId }));
    return Result.ok();
  }

  /** Whether the hold still runs at `at`: it is held, and its time has not passed. */
  running(at: Date = new Date()): boolean {
    return this.#status === HoldStatus.HELD && at.getTime() < this.#expiresAt.getTime();
  }

  get id(): Id {
    return this._id;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get travellerId(): string {
    return this.#travellerId;
  }

  get stay(): NightRange {
    return this.#stay;
  }

  get expiresAt(): Date {
    return this.#expiresAt;
  }

  private facts() {
    return {
      holdId: this.id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
    };
  }
}
