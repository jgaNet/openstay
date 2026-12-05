import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { QuotedListing, stayQuotable } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { HoldReleasedEvent, HoldUsedEvent, NightsHeldEvent } from './HoldEvents';
import { HoldNotRunning, HoldNotTheTravellers } from './HoldExceptions';

export type HoldStatus = 'held' | 'released' | 'used';

export interface HoldSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** An ISO instant. */
  expiresAt: string;
  status: HoldStatus;
  /** The group the hold was placed in with the holds of other listings, as one stay; `null` for a hold placed on its own. */
  groupId: string | null;
  version: number;
}

const STATUSES: readonly HoldStatus[] = ['held', 'released', 'used'];

/**
 * A traveller holding the nights of a stay while they decide. It is placed for everything a quote would give, and
 * refused for everything a quote would refuse; it runs until `expiresAt`, and ends earlier when its traveller releases
 * it or books a stay that shares a night with it, which uses it up. Past its time it has ended with nobody acting: time
 * is a parameter, and no sweep is needed. The calendar takes its nights, and gives them back when it ends.
 *
 * A hold may be placed in a group (the group-holds storm): the holds of several listings, placed in one decision, which share one end
 * and count as one stay; releasing any of them releases the others still running (`HoldGroup`).
 */
export class Hold extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: Id;
  readonly #stay: QuoteStay;
  readonly #expiresAt: Date;
  readonly #groupId: string | null;
  #status: HoldStatus;

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    stay: QuoteStay,
    expiresAt: Date,
    status: HoldStatus,
    groupId: string | null,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#stay = stay;
    this.#expiresAt = expiresAt;
    this.#status = status;
    this.#groupId = groupId;
  }

  /** Holds the stay's nights for `ttlSeconds`, refused as a quote of it would be. Records NightsHeld. */
  static place({
    listing,
    traveller,
    stay,
    nightsFree,
    ttlSeconds,
    at = new Date(),
  }: {
    listing: QuotedListing;
    traveller: Id;
    stay: QuoteStay;
    nightsFree: boolean;
    ttlSeconds: number;
    at?: Date;
  }): IResult<Hold> {
    const quotable = stayQuotable({ listing, traveller, stay, nightsFree, at });
    if (quotable.isFailure()) return Result.fail(quotable.error);

    const hold = new Hold(
      Id.generate(),
      listing.id,
      traveller,
      stay,
      new Date(at.getTime() + ttlSeconds * 1000),
      'held',
      null,
      0,
    );
    hold.record(
      NightsHeldEvent.set({
        holdId: hold.id,
        listingId: listing.id,
        travellerId: traveller.value,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests: stay.guests,
        expiresAt: hold.expiresAt.toISOString(),
      }),
    );
    return Result.ok(hold);
  }

  /**
   * Holds the stay's nights as one hold of a group, until the end the group gives every hold of it, refused as a quote of it would be
   * and as `place` refuses it. Records NightsHeld. The group decides which listings it holds and when they end (`HoldGroup`).
   */
  static placeInGroup({
    groupId,
    expiresAt,
    listing,
    traveller,
    stay,
    nightsFree,
    at,
  }: {
    groupId: string;
    expiresAt: Date;
    listing: QuotedListing;
    traveller: Id;
    stay: QuoteStay;
    nightsFree: boolean;
    at: Date;
  }): IResult<Hold> {
    const quotable = stayQuotable({ listing, traveller, stay, nightsFree, at });
    if (quotable.isFailure()) return Result.fail(quotable.error);

    const hold = new Hold(Id.generate(), listing.id, traveller, stay, expiresAt, 'held', groupId, 0);
    hold.record(
      NightsHeldEvent.set({
        holdId: hold.id,
        listingId: listing.id,
        travellerId: traveller.value,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests: stay.guests,
        expiresAt: hold.expiresAt.toISOString(),
      }),
    );
    return Result.ok(hold);
  }

  /** Rebuilds a hold from storage. It records nothing, and throws on a hold storage could not have kept. */
  static fromSnapshot(snapshot: HoldSnapshot): Hold {
    const stay = QuoteStay.create(snapshot);
    if (stay.isFailure()) throw new Error(`The stored hold ${snapshot.id} has no valid stay`);
    const expiresAt = new Date(snapshot.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw new Error(`The stored hold ${snapshot.id} has no valid expiry`);
    if (!STATUSES.includes(snapshot.status)) throw new Error(`The stored hold ${snapshot.id} has no valid status`);
    if (snapshot.groupId !== null && (typeof snapshot.groupId !== 'string' || snapshot.groupId === '')) {
      throw new Error(`The stored hold ${snapshot.id} has no valid group`);
    }

    return new Hold(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      stay.data,
      expiresAt,
      snapshot.status,
      snapshot.groupId,
      snapshot.version,
    );
  }

  get id(): string {
    return this._id.value;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get travellerId(): Id {
    return this.#travellerId;
  }

  get stay(): QuoteStay {
    return this.#stay;
  }

  get expiresAt(): Date {
    return this.#expiresAt;
  }

  /** The group the hold was placed in, or `null` for a hold placed on its own. */
  get groupId(): string | null {
    return this.#groupId;
  }

  /** Whether the hold still holds its nights at `at`: neither released, nor used, nor past its time. */
  isRunning(at: Date = new Date()): boolean {
    return this.#status === 'held' && this.#expiresAt.getTime() > at.getTime();
  }

  /** Whether the hold keeps one of the given nights. */
  sharesANightWith(nights: string[]): boolean {
    const mine = new Set(this.#stay.nightList);
    return nights.some(night => mine.has(night));
  }

  /** Its traveller ends the hold before its time. Refused to anyone else, and on a hold that has already ended. */
  releaseBy(by: Id, at: Date = new Date()): IResult<undefined> {
    if (!this.#travellerId.equals(by)) return Result.fail(new HoldNotTheTravellers());
    if (!this.isRunning(at)) return Result.fail(new HoldNotRunning(this.#status));

    this.#status = 'released';
    this.record(
      HoldReleasedEvent.set({ holdId: this.id, listingId: this.#listingId, travellerId: this.#travellerId.value }),
    );
    return Result.ok();
  }

  /**
   * Its traveller closed their account (ADR 52): the hold ends now, as released, with nobody's act but the closing's. Refused on
   * a hold that has already ended, as a release is.
   */
  releaseOfClosedAccount(at: Date = new Date()): IResult<undefined> {
    if (!this.isRunning(at)) return Result.fail(new HoldNotRunning(this.#status));

    this.#status = 'released';
    this.record(
      HoldReleasedEvent.set({ holdId: this.id, listingId: this.#listingId, travellerId: this.#travellerId.value }),
    );
    return Result.ok();
  }

  /** Its traveller booked a stay sharing a night with it: the hold is used up. Refused on a hold that has ended. */
  use(bookingId: Id, at: Date = new Date()): IResult<undefined> {
    if (!this.isRunning(at)) return Result.fail(new HoldNotRunning(this.#status));

    this.#status = 'used';
    this.record(
      HoldUsedEvent.set({
        holdId: this.id,
        listingId: this.#listingId,
        travellerId: this.#travellerId.value,
        bookingId: bookingId.value,
      }),
    );
    return Result.ok();
  }

  toSnapshot(): HoldSnapshot {
    return {
      id: this.id,
      listingId: this.#listingId,
      travellerId: this.#travellerId.value,
      checkIn: this.#stay.checkIn,
      checkOut: this.#stay.checkOut,
      guests: this.#stay.guests,
      expiresAt: this.#expiresAt.toISOString(),
      status: this.#status,
      groupId: this.#groupId,
      version: this.version,
    };
  }
}
