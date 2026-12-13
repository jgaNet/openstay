import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';
import { CURRENCY_CODES, CurrencyCode } from '@SharedKernel/Domain/Money';

import { DAY_MS, nightOf, parseDay } from '@Contexts/Booking/Domain/Night';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

import { channelOfCalendar, isOutsideChannel } from './OutsideChannel';
import { NO_DETAILS, OutsideStayDetails, OutsideStayFields } from './OutsideStayDetails';
import {
  OutsideGuestErasedEvent,
  OutsideStayCancelledEvent,
  OutsideStayCompletedEvent,
  OutsideStayEndedEvent,
  OutsideStayMovedEvent,
  OutsideStayRecordedEvent,
} from './OutsideStayEvents';
import { ImportedStayNotCancellable, NotTheStayHost, OutsideStayCancelled } from './OutsideStayExceptions';
import { OutsideStayView } from './OutsideStayReadModels';

/** Where a stay taken elsewhere came from: an event of an outside calendar, or the host's hand. */
export type OutsideStaySource = 'imported' | 'recorded';

/** `active` while it stands; `ended` once its event left its calendar; `cancelled` once its host cancelled it (recorded by hand only). */
export type OutsideStayStatus = 'active' | 'ended' | 'cancelled';

/** How long a guest's name is kept after the stay ended, in years: the time a host keeps records for tax (the outside-stays storm). */
export const GUEST_NAME_KEPT_YEARS = 3;

export interface OutsideStaySnapshot extends OutsideStayFields {
  id: string;
  listingId: string;
  hostId: string;
  source: OutsideStaySource;
  /** The outside calendar and the UID of the event an imported stay follows; null for a stay recorded by hand. */
  url: string | null;
  uid: string | null;
  /** The first night and the day after the last, YYYY-MM-DD. */
  from: string;
  to: string;
  status: OutsideStayStatus;
  /** When its event left its calendar, an ISO instant; null while it has not. */
  endedAt: string | null;
  /** When its guest's name was erased, an ISO instant; null while it was not. */
  guestErasedAt: string | null;
  version: number;
}

const SOURCES: readonly OutsideStaySource[] = ['imported', 'recorded'];
const STATUSES: readonly OutsideStayStatus[] = ['active', 'ended', 'cancelled'];

/** The day, YYYY-MM-DD, `years` calendar years after `day`. */
function yearsAfter(day: string, years: number): string {
  const date = parseDay(day) as Date;
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return nightOf(date);
}

/**
 * A stay taken elsewhere (the outside-stays storm): a stay at one of the host's listings that Port Ouvert did not take, born either from an
 * event an outside calendar holds, one stay per event followed by its UID, or from the host, who records one by hand on free nights, which
 * the listing's calendar takes in the same transaction. Its host completes it with its channel, its guest, its guests' number, its amount
 * and its notes; completing it changes no night. An imported stay moves when its event moves and ends when its event leaves the calendar;
 * a stay recorded by hand is cancelled by its host only. The guest's name is the host's record: it is erased three years after the stay
 * ended, or when the host's account closes, and the stay and its figures stay. Time is a parameter.
 */
export class OutsideStay extends AggregateRoot {
  readonly #listingId: string;
  readonly #hostId: Id;
  readonly #source: OutsideStaySource;
  readonly #url: string | null;
  readonly #uid: string | null;
  #from: string;
  #to: string;
  #fields: OutsideStayFields;
  #status: OutsideStayStatus;
  #endedAt: Date | null;
  #guestErasedAt: Date | null;

  private constructor(
    snapshot: Omit<OutsideStaySnapshot, 'endedAt' | 'guestErasedAt'> & {
      endedAt: Date | null;
      guestErasedAt: Date | null;
    },
  ) {
    super(new Id(snapshot.id), snapshot.version);
    this.#listingId = snapshot.listingId;
    this.#hostId = new Id(snapshot.hostId);
    this.#source = snapshot.source;
    this.#url = snapshot.url;
    this.#uid = snapshot.uid;
    this.#from = snapshot.from;
    this.#to = snapshot.to;
    this.#fields = {
      channel: snapshot.channel,
      guestName: snapshot.guestName,
      guests: snapshot.guests,
      amount: snapshot.amount,
      currency: snapshot.currency,
      notes: snapshot.notes,
    };
    this.#status = snapshot.status;
    this.#endedAt = snapshot.endedAt;
    this.#guestErasedAt = snapshot.guestErasedAt;
  }

  /**
   * The stay an event of an outside calendar holds, followed by its calendar's address and its UID, from its first night to the day after
   * its last. Its channel is guessed from the calendar's address. Records OutsideStayRecorded.
   */
  static importedFrom({
    listingId,
    hostId,
    url,
    uid,
    from,
    to,
  }: {
    listingId: string;
    hostId: Id;
    url: string;
    uid: string;
    from: string;
    to: string;
  }): OutsideStay {
    const stay = new OutsideStay({
      id: Id.generate().value,
      listingId,
      hostId: hostId.value,
      source: 'imported',
      url,
      uid,
      from,
      to,
      ...NO_DETAILS,
      channel: channelOfCalendar(url),
      status: 'active',
      endedAt: null,
      guestErasedAt: null,
      version: 0,
    });
    stay.record(OutsideStayRecordedEvent.set({ id: stay.id, listingId, source: 'imported', from, to }));
    return stay;
  }

  /**
   * A stay the host, or a manager of the listing's organisation, records by hand over the nights of `range`, with what they say of it.
   * The listing's calendar takes the nights in the same transaction, and refuses nights that are not free. Records OutsideStayRecorded.
   */
  static recordedByHand({
    listingId,
    hostId,
    by,
    range,
    details,
  }: {
    listingId: string;
    hostId: Id;
    by: ListingCaller;
    range: NightRange;
    details: OutsideStayDetails;
  }): IResult<OutsideStay> {
    if (!hostId.equals(by.id) && !by.managesOrganisation) return Result.fail(new NotTheStayHost());
    const fields = details.over(NO_DETAILS);
    if (fields.isFailure()) return Result.fail(fields.error);

    const stay = new OutsideStay({
      id: Id.generate().value,
      listingId,
      hostId: hostId.value,
      source: 'recorded',
      url: null,
      uid: null,
      from: range.value.from,
      to: range.value.to,
      ...fields.data,
      status: 'active',
      endedAt: null,
      guestErasedAt: null,
      version: 0,
    });
    stay.record(
      OutsideStayRecordedEvent.set({
        id: stay.id,
        listingId,
        source: 'recorded',
        from: range.value.from,
        to: range.value.to,
      }),
    );
    return Result.ok(stay);
  }

  /** Rebuilds a stay from storage. It records nothing; a source, status, channel or currency it does not know is corrupted storage. */
  static fromSnapshot(snapshot: OutsideStaySnapshot): OutsideStay {
    if (!SOURCES.includes(snapshot.source)) throw new Error(`Corrupted outside stay source ${snapshot.source}`);
    if (!STATUSES.includes(snapshot.status)) throw new Error(`Corrupted outside stay status ${snapshot.status}`);
    if (snapshot.channel !== null && !isOutsideChannel(snapshot.channel))
      throw new Error(`Corrupted outside stay channel ${snapshot.channel}`);
    if (snapshot.currency !== null && !CURRENCY_CODES.includes(snapshot.currency))
      throw new Error(`Corrupted outside stay currency ${snapshot.currency}`);
    if (!parseDay(snapshot.from) || !parseDay(snapshot.to) || snapshot.to <= snapshot.from)
      throw new Error(`Corrupted outside stay dates ${snapshot.from} to ${snapshot.to}`);
    return new OutsideStay({
      ...snapshot,
      endedAt: snapshot.endedAt ? new Date(snapshot.endedAt) : null,
      guestErasedAt: snapshot.guestErasedAt ? new Date(snapshot.guestErasedAt) : null,
    });
  }

  get id(): string {
    return this._id.value;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get source(): OutsideStaySource {
    return this.#source;
  }

  get url(): string | null {
    return this.#url;
  }

  get uid(): string | null {
    return this.#uid;
  }

  get from(): string {
    return this.#from;
  }

  get to(): string {
    return this.#to;
  }

  get status(): OutsideStayStatus {
    return this.#status;
  }

  /** The nights of the stay, each YYYY-MM-DD, in date order. */
  nights(): string[] {
    const nights: string[] = [];
    for (let day = parseDay(this.#from) as Date; nightOf(day) < this.#to; day = new Date(day.getTime() + DAY_MS)) {
      nights.push(nightOf(day));
    }
    return nights;
  }

  /** Whether this stay follows the event of that calendar with that UID, and still stands. */
  follows(url: string, uid: string): boolean {
    return this.#source === 'imported' && this.#status === 'active' && this.#url === url && this.#uid === uid;
  }

  /**
   * The event it follows runs on these dates now: the stay moves with it. Records OutsideStayMoved when the dates changed, and answers
   * whether they did.
   */
  followEvent(from: string, to: string): boolean {
    if (this.#status !== 'active' || (from === this.#from && to === this.#to)) return false;
    this.#from = from;
    this.#to = to;
    this.record(OutsideStayMovedEvent.set({ id: this.id, listingId: this.#listingId, from, to }));
    return true;
  }

  /** The event it follows left its calendar at `at`: the stay is followed no more. Records OutsideStayEnded, once. */
  endWithEvent(at: Date): void {
    if (this.#source !== 'imported' || this.#status !== 'active') return;
    this.#status = 'ended';
    this.#endedAt = at;
    this.record(OutsideStayEndedEvent.set({ id: this.id, listingId: this.#listingId }));
  }

  /**
   * The host, or a manager of the listing's organisation, completes the stay with what they say of it: every field optional, each refused
   * by its rule's name when it is not allowed. A cancelled stay is not completed. No night changes. Records OutsideStayCompleted.
   */
  completeWith(by: ListingCaller, details: OutsideStayDetails): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheStayHost());
    if (this.#status === 'cancelled') return Result.fail(new OutsideStayCancelled());
    const fields = details.over(this.#fields);
    if (fields.isFailure()) return Result.fail(fields.error);

    this.#fields = fields.data;
    this.record(OutsideStayCompletedEvent.set({ id: this.id, listingId: this.#listingId }));
    return Result.ok();
  }

  /**
   * The host, or a manager of the listing's organisation, cancels a stay they recorded by hand: its nights are freed by the calendar in the
   * same transaction. An imported stay is cancelled on its own calendar, never here. Records OutsideStayCancelled.
   */
  cancelRecorded(by: ListingCaller): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheStayHost());
    if (this.#source === 'imported') return Result.fail(new ImportedStayNotCancellable());
    if (this.#status === 'cancelled') return Result.fail(new OutsideStayCancelled());

    this.#status = 'cancelled';
    this.record(
      OutsideStayCancelledEvent.set({ id: this.id, listingId: this.#listingId, from: this.#from, to: this.#to }),
    );
    return Result.ok();
  }

  /** The day its guest's name is erased on: three years after the stay ended, its last night's morning (YYYY-MM-DD). */
  get guestErasedOn(): string {
    return yearsAfter(this.#to, GUEST_NAME_KEPT_YEARS);
  }

  /**
   * The sweep erases the guest's name once three years have passed at `at` since the stay ended; the stay and its figures stay. Records
   * OutsideGuestErased, and answers whether it erased one.
   */
  eraseGuestWhenDue(at: Date): boolean {
    if (this.#fields.guestName === null || nightOf(at) < this.guestErasedOn) return false;
    this.#fields = { ...this.#fields, guestName: null };
    this.#guestErasedAt = at;
    this.record(OutsideGuestErasedEvent.set({ id: this.id, listingId: this.#listingId }));
    return true;
  }

  /** The host's account closed: the guest's name is erased at once, at `at`; the stay and its figures stay. Records OutsideGuestErased. */
  eraseGuestOfClosedHost(at: Date): boolean {
    if (this.#fields.guestName === null) return false;
    this.#fields = { ...this.#fields, guestName: null };
    this.#guestErasedAt = at;
    this.record(OutsideGuestErasedEvent.set({ id: this.id, listingId: this.#listingId }));
    return true;
  }

  /** The host of the listing, or a manager of its organisation, acts on the stay; a viewer and anyone else do not. */
  private actsForHost(by: ListingCaller): boolean {
    return this.#hostId.equals(by.id) || by.managesOrganisation;
  }

  /** The stay as its host side reads it. */
  toView(): OutsideStayView {
    return viewOf(this.toSnapshot());
  }

  toSnapshot(): OutsideStaySnapshot {
    return {
      id: this.id,
      listingId: this.#listingId,
      hostId: this.#hostId.value,
      source: this.#source,
      url: this.#url,
      uid: this.#uid,
      from: this.#from,
      to: this.#to,
      ...this.#fields,
      status: this.#status,
      endedAt: this.#endedAt ? this.#endedAt.toISOString() : null,
      guestErasedAt: this.#guestErasedAt ? this.#guestErasedAt.toISOString() : null,
      version: this.version,
    };
  }
}

/**
 * Whether a stay taken elsewhere counts in the host's figures, occupancy and tax (the outside-stays storm): it stands, or its event left its
 * calendar once its first night had come, which says it was stayed. A stay cancelled, or whose event left before its first night, does not.
 */
export function stayed(stay: Pick<OutsideStaySnapshot, 'status' | 'endedAt' | 'from'>): boolean {
  if (stay.status === 'active') return true;
  if (stay.status === 'cancelled' || stay.endedAt === null) return false;
  return stay.endedAt.slice(0, 10) >= stay.from;
}

/** The stay as its host side reads it, from what is stored. */
export function viewOf(snapshot: OutsideStaySnapshot): OutsideStayView {
  return {
    id: snapshot.id,
    listingId: snapshot.listingId,
    source: snapshot.source,
    checkIn: snapshot.from,
    checkOut: snapshot.to,
    nights: Math.round(
      ((parseDay(snapshot.to) as Date).getTime() - (parseDay(snapshot.from) as Date).getTime()) / DAY_MS,
    ),
    channel: snapshot.channel,
    guestName: snapshot.guestName,
    guests: snapshot.guests,
    amount: snapshot.amount,
    currency: snapshot.currency as CurrencyCode | null,
    notes: snapshot.notes,
    status: snapshot.status,
    stayed: stayed(snapshot),
    guestErased: snapshot.guestErasedAt !== null,
  };
}
