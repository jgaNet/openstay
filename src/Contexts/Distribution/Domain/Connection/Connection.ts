import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ConnectionActor, mayChange } from '@Contexts/Distribution/Domain/Actor';
import { DAY_MS, dayOf, nightsBetween, parseDay } from '@Contexts/Distribution/Domain/Night';

import { ChannelChange, ChannelUpdate } from './ChannelUpdate';
import { ActivityEntry, ConnectionSnapshot, ConnectionStatus, Mapping, RequestReceived, Reservation } from './DTOs';
import { ChannelPriceReference, withinChannelPriceBounds } from './ChannelPriceBounds';
import {
  ChannelAvailabilityReceivedEvent,
  ChannelRatesReceivedEvent,
  ChannelRestrictionsReceivedEvent,
  ConnectionPausedEvent,
  ConnectionProvenEvent,
  ConnectionResumedEvent,
  EstablishmentConnectedEvent,
  EstablishmentDisconnectedEvent,
  ReservationCancellationToldEvent,
  TellingGivenUpEvent,
  ReservationChangeToldEvent,
  ReservationToldEvent,
  RoomTypesMappedEvent,
} from './ConnectionEvents';
import {
  ConnectionAlreadyThere,
  ConnectionDisconnected,
  ConnectionPending,
  InvalidMapping,
  InvalidPropertyId,
  NotAnEstablishmentManager,
  RoomTypeNotOfEstablishment,
} from './ConnectionExceptions';

/**
 * A pending connection's hotel code is proven within this many hours of being given (ADR 162); past them, what the channel manager
 * sends with it is applied to nothing, and the establishment is connected again for a new code.
 */
export const HOTEL_CODE_HOURS = 48;

/** A hotel code Akoste gives: 32 to 100 lowercase letters and digits, drawn at random (IHotelCodes). */
const HOTEL_CODE = /^[a-z0-9]{32,100}$/;

/** The activity keeps this many lines, the newest. */
export const ACTIVITY_MAX = 200;

/**
 * The ids of the updates received in this many days are kept, so that an update sent twice in that time is applied once (ADR 156): a
 * count of the last ones would forget a request a busy property pushed out of the list, and let it be applied again.
 */
export const REQUEST_IDS_DAYS = 7;

/** Past this many ids kept, the oldest are forgotten all the same, so that a connection's row stays bounded. */
export const REQUEST_IDS_MAX = 5_000;

/** An update speaks of nights up to this many days from today; a night further is applied to nothing. */
export const UPDATE_HORIZON_DAYS = 2 * 366;

/** A text the channel manager names something by: 1 to 100 characters, its spaces at either end dropped; null otherwise. */
function channelId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const id = raw.trim();
  return id.length >= 1 && id.length <= 100 ? id : null;
}

/** What the channel manager says of a booking: told as a reservation, or not told, with why (no channel manager, a type not mapped). */
export type TellingOutcome = { told: true } | { told: false; reason: string };

/** Why a booking is not told when its telling was given up, three days after it first failed (ADR 183): the connection records it. */
export const GAVE_UP = 'gaveUp';

/** A booking to tell, in Distribution's words: the unit's type, the stay, and what it costs, prepaid through Akoste. */
export interface BookingToTell {
  bookingId: string;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
}

/**
 * The connection of an establishment to its property in a channel manager (ADR 151): the property's id there as the host gives it, the
 * hotel code Akoste drew for it, which the channel manager sends (ADR 162), whether it is pending, connected, paused or disconnected,
 * the mapping of each room type to the channel manager's room type and to the one rate followed, what was last
 * applied to each night, the bookings told, and the activity. It translates and keeps; it decides no night, no price and no booking.
 *
 * What the channel manager sends is said, by room type and night, as ChannelAvailabilityReceived, ChannelRatesReceived and
 * ChannelRestrictionsReceived, for Hotels to apply. Late, twice or out of order, an update for a night older than the one already
 * applied changes nothing; an update for a connection paused or disconnected, a pending one whose code expired, or a type not mapped, is recorded on the activity and
 * applied to nothing. Each booking of a unit is told once, its change of dates and its cancellation after it.
 */
export class Connection extends AggregateRoot {
  readonly #establishmentId: string;
  readonly #organisationId: string;
  readonly #channel: string;
  #propertyId: string;
  #hotelCode: string;
  #status: ConnectionStatus;
  #connectedAt: string;
  #mappings: Mapping[];
  #applied: Map<string, string>;
  #requestIds: RequestReceived[];
  #reservations: Map<string, Reservation>;
  #activity: ActivityEntry[];

  private constructor(id: Id, version: number, s: Omit<ConnectionSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#establishmentId = s.establishmentId;
    this.#organisationId = s.organisationId;
    this.#channel = s.channel;
    this.#propertyId = s.propertyId;
    this.#hotelCode = s.hotelCode;
    this.#status = s.status;
    this.#connectedAt = s.connectedAt;
    this.#mappings = s.mappings.map(each => ({ ...each }));
    this.#applied = new Map(Object.entries(s.applied));
    this.#requestIds = s.requestIds.map(each => ({ ...each }));
    this.#reservations = new Map(s.reservations.map(each => [each.bookingId, { ...each }]));
    this.#activity = s.activity.map(each => ({ ...each }));
  }

  /**
   * Connects the establishment to its property in the channel manager, by the property's id there: the actor is the owner or a manager
   * of the establishment's organisation. A connection has no mapping yet. It is pending (ADR 162): nothing proves the property is the
   * host's until the channel manager sends `hotelCode`, the code Akoste drew for it, which the host enters in the channel manager for
   * that property; the property's id is the host's word, and holds nothing.
   */
  static connect(input: {
    establishment: { id: string; organisationId: string };
    by: ConnectionActor;
    channel: string;
    propertyId: unknown;
    hotelCode: string;
    at: Date;
  }): IResult<Connection> {
    if (!mayChange(input.by)) return Result.fail(new NotAnEstablishmentManager());
    const propertyId = channelId(input.propertyId);
    if (propertyId === null) return Result.fail(new InvalidPropertyId(input.propertyId));
    const hotelCode = drawn(input.hotelCode);

    const at = input.at.toISOString();
    const connection = new Connection(Id.generate(), 0, {
      establishmentId: input.establishment.id,
      organisationId: input.establishment.organisationId,
      channel: input.channel,
      propertyId,
      hotelCode,
      status: 'pending',
      connectedAt: at,
      mappings: [],
      applied: {},
      requestIds: [],
      reservations: [],
      activity: [],
    });
    connection.record(
      EstablishmentConnectedEvent.set({
        connectionId: connection._id.value,
        establishmentId: input.establishment.id,
        channel: input.channel,
        propertyId,
        by: input.by.id.value,
        at,
      }),
    );
    return Result.ok(connection);
  }

  /** Rebuilds a connection from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ConnectionSnapshot): Connection {
    const { id, version, ...rest } = snapshot;
    if (!['pending', 'connected', 'paused', 'disconnected'].includes(rest.status)) {
      throw new Error(`Corrupted connection ${id}`);
    }
    if (typeof rest.hotelCode !== 'string' || rest.hotelCode.length === 0)
      throw new Error(`Corrupted connection ${id}`);
    if (
      !Array.isArray(rest.mappings) ||
      !Array.isArray(rest.reservations) ||
      !Array.isArray(rest.activity) ||
      !Array.isArray(rest.requestIds)
    ) {
      throw new Error(`Corrupted connection ${id}`);
    }
    // A connection kept before the ids were dated holds bare ids: each is dated at its connection, the earliest it can have come.
    const requestIds = (rest.requestIds as unknown[]).map(each =>
      typeof each === 'string' ? { id: each, at: rest.connectedAt } : (each as RequestReceived),
    );
    return new Connection(new Id(id), version, { ...rest, requestIds });
  }

  get establishmentId(): string {
    return this.#establishmentId;
  }

  get organisationId(): string {
    return this.#organisationId;
  }

  get channel(): string {
    return this.#channel;
  }

  get propertyId(): string {
    return this.#propertyId;
  }

  get status(): ConnectionStatus {
    return this.#status;
  }

  /** The code the channel manager sends for the property (ADR 162): a secret, read by the connection's owner and managers only. */
  get hotelCode(): string {
    return this.#hotelCode;
  }

  /** When a pending connection's hotel code stops proving anything; null once it is proven or disconnected. */
  get hotelCodeExpiresAt(): Date | null {
    return this.#status === 'pending' ? hotelCodeExpiry(this.#connectedAt) : null;
  }

  /** The mapping of a room type, or null when it is not mapped. */
  mappingOf(roomTypeId: string): Mapping | null {
    const mapping = this.#mappings.find(each => each.roomTypeId === roomTypeId);
    return mapping ? { ...mapping } : null;
  }

  /** The booking as the connection knows it, or null when it was never told nor noted as not told. */
  reservationOf(bookingId: string): Reservation | null {
    const reservation = this.#reservations.get(bookingId);
    return reservation ? { ...reservation } : null;
  }

  /** The bookings it knows, in the order they were first told or noted. */
  get reservations(): Reservation[] {
    return [...this.#reservations.values()].map(each => ({ ...each }));
  }

  /**
   * Its owner or a manager connects a disconnected or pending establishment again, to the property named, with a new hotel code: pending
   * until the channel manager sends it (ADR 162), the code given before proving nothing any more. The mapping and what was applied are
   * kept; a connection connected or paused is refused, as a second one would be.
   */
  reconnect(by: ConnectionActor, propertyId: unknown, hotelCode: string, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'connected' || this.#status === 'paused') {
      return Result.fail(new ConnectionAlreadyThere(this.#establishmentId));
    }
    const id = channelId(propertyId);
    if (id === null) return Result.fail(new InvalidPropertyId(propertyId));

    this.#propertyId = id;
    this.#hotelCode = drawn(hotelCode);
    this.#status = 'pending';
    this.#connectedAt = at.toISOString();
    this.record(
      EstablishmentConnectedEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        channel: this.#channel,
        propertyId: this.#propertyId,
        by: by.id.value,
        at: this.#connectedAt,
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager maps the establishment's room types (`roomTypeIds`, as Hotels says them now): each room type mapped is one of
   * them, named once, to a room type of the channel manager named once, and to the one rate followed. The mapping replaces the one it
   * had. A disconnected connection is refused.
   */
  map(by: ConnectionActor, mappings: Mapping[], roomTypeIds: string[], at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'disconnected') return Result.fail(new ConnectionDisconnected());

    const checked: Mapping[] = [];
    for (const mapping of mappings) {
      if (!roomTypeIds.includes(mapping.roomTypeId))
        return Result.fail(new RoomTypeNotOfEstablishment(mapping.roomTypeId));
      const channelRoomTypeId = channelId(mapping.channelRoomTypeId);
      const channelRateId = channelId(mapping.channelRateId);
      if (channelRoomTypeId === null || channelRateId === null) {
        return Result.fail(
          new InvalidMapping("the channel manager's room type and rate are texts of 1 to 100 characters"),
        );
      }
      if (checked.some(each => each.roomTypeId === mapping.roomTypeId)) {
        return Result.fail(new InvalidMapping('a room type is mapped once'));
      }
      if (checked.some(each => each.channelRoomTypeId === channelRoomTypeId)) {
        return Result.fail(new InvalidMapping('a room type of the channel manager is mapped once'));
      }
      checked.push({ roomTypeId: mapping.roomTypeId, channelRoomTypeId, channelRateId });
    }

    this.#mappings = checked;
    this.record(
      RoomTypesMappedEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        mappings: checked.map(each => ({ ...each })),
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /** Its owner or a manager pauses the connection; paused already, nothing changes. A disconnected or pending one is refused. */
  pause(by: ConnectionActor, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'disconnected') return Result.fail(new ConnectionDisconnected());
    if (this.#status === 'pending') return Result.fail(new ConnectionPending());
    if (this.#status === 'paused') return Result.ok(this._id.value);

    this.#status = 'paused';
    this.record(
      ConnectionPausedEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager resumes a paused connection; connected already, nothing changes. A disconnected or pending one is refused: a
   * pending connection is connected by the channel manager's hotel code only (ADR 162).
   */
  resume(by: ConnectionActor, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'disconnected') return Result.fail(new ConnectionDisconnected());
    if (this.#status === 'pending') return Result.fail(new ConnectionPending());
    if (this.#status === 'connected') return Result.ok(this._id.value);

    this.#status = 'connected';
    this.record(
      ConnectionResumedEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager disconnects the establishment: nothing it sends is applied any more, no booking is told, and every night the
   * channel manager had closed is to be opened (EstablishmentDisconnected). Disconnected already, nothing changes.
   */
  disconnect(by: ConnectionActor, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'disconnected') return Result.ok(this._id.value);

    this.#status = 'disconnected';
    this.#applied = new Map();
    this.record(
      EstablishmentDisconnectedEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * What the channel manager sent with the connection's hotel code, received at `at`. A pending connection is proven by it (ADR 162):
   * within HOTEL_CODE_HOURS of the code being given, the connection is connected (ConnectionProven) and the update is received as on any
   * connected one; past them, it is recorded on the activity as codeExpired and applied to nothing. An update already received (its request's id) changes nothing. While the
   * connection is paused or disconnected it is recorded on the activity and applied to nothing; so is a change of a room type not mapped,
   * or of a rate other than the one followed, and a price out of the bounds of the room type's own nightly price (`prices`, by room
   * type, ChannelPriceBounds, ADR 156): the price is flagged on the activity as priceOutOfBounds, never applied. An update's request id
   * is kept REQUEST_IDS_DAYS days. Otherwise each night from today, up to UPDATE_HORIZON_DAYS ahead, whose last update applied
   * is not older than this one (`sentAt`, or `at` when the channel manager does not say when it sent it) changes nothing, and the others
   * are said by room type: ChannelAvailabilityReceived, ChannelRatesReceived, ChannelRestrictionsReceived. Answers how many nights were
   * said.
   */
  receive(update: ChannelUpdate, at: Date, prices: ReadonlyMap<string, ChannelPriceReference>): number {
    const since = at.getTime() - REQUEST_IDS_DAYS * DAY_MS;
    this.#requestIds = this.#requestIds.filter(each => new Date(each.at).getTime() >= since);
    if (this.#requestIds.some(each => each.id === update.requestId)) return 0;
    this.#requestIds = [{ id: update.requestId, at: at.toISOString() }, ...this.#requestIds].slice(0, REQUEST_IDS_MAX);

    if (this.#status === 'pending') {
      if (at.getTime() >= hotelCodeExpiry(this.#connectedAt).getTime()) {
        this.note(at, { kind: 'ignored', subject: 'update', reason: 'codeExpired', nights: 0 });
        return 0;
      }
      // The channel manager sent the code in time: the property is the host's, and the connection connected.
      this.#status = 'connected';
      this.#connectedAt = at.toISOString();
      this.record(
        ConnectionProvenEvent.set({
          connectionId: this._id.value,
          establishmentId: this.#establishmentId,
          at: this.#connectedAt,
        }),
      );
    }
    if (this.#status !== 'connected') {
      this.note(at, { kind: 'ignored', subject: 'update', reason: this.#status, nights: 0 });
      return 0;
    }

    const sent = update.sentAt === null ? at : new Date(update.sentAt);
    const instant = Number.isNaN(sent.getTime()) ? at : sent;
    const today = dayOf(at);
    const horizon = dayOf(new Date((parseDay(today) as Date).getTime() + UPDATE_HORIZON_DAYS * DAY_MS));
    this.forgetBefore(today);

    const availability = new Map<string, Map<string, number>>();
    const rates = new Map<string, { currency: string; nights: Map<string, number> }>();
    const restrictions = new Map<string, Map<string, RestrictionNight>>();
    let said = 0;

    for (const change of update.changes) {
      const mapping = this.#mappings.find(each => each.channelRoomTypeId === change.channelRoomTypeId);
      if (!mapping) {
        this.note(at, { kind: 'ignored', subject: change.kind, reason: 'notMapped', nights: 0 });
        continue;
      }
      if (change.kind !== 'availability' && change.channelRateId !== mapping.channelRateId) {
        this.note(at, {
          kind: 'ignored',
          subject: change.kind,
          roomTypeId: mapping.roomTypeId,
          reason: 'otherRate',
          nights: 0,
        });
        continue;
      }
      if (!valid(change)) {
        this.note(at, {
          kind: 'ignored',
          subject: change.kind,
          roomTypeId: mapping.roomTypeId,
          reason: 'invalid',
          nights: 0,
        });
        continue;
      }
      if (change.kind === 'rates' && !withinChannelPriceBounds(change, prices.get(mapping.roomTypeId))) {
        this.note(at, {
          kind: 'ignored',
          subject: change.kind,
          roomTypeId: mapping.roomTypeId,
          reason: 'priceOutOfBounds',
          nights: 0,
        });
        continue;
      }

      const nights = nightsBetween(change.from, change.to, today, horizon).filter(night =>
        this.newer(change.kind, mapping.roomTypeId, night, instant),
      );
      if (nights.length === 0) {
        this.note(at, {
          kind: 'ignored',
          subject: change.kind,
          roomTypeId: mapping.roomTypeId,
          reason: 'stale',
          nights: 0,
        });
        continue;
      }
      nights.forEach(night => this.#applied.set(key(change.kind, mapping.roomTypeId, night), instant.toISOString()));
      said += nights.length;
      this.note(at, {
        kind: 'received',
        subject: change.kind,
        roomTypeId: mapping.roomTypeId,
        reason: null,
        nights: nights.length,
      });

      if (change.kind === 'availability') {
        const byNight = availability.get(mapping.roomTypeId) ?? new Map<string, number>();
        nights.forEach(night => byNight.set(night, change.rooms));
        availability.set(mapping.roomTypeId, byNight);
      } else if (change.kind === 'rates') {
        const byNight = rates.get(mapping.roomTypeId) ?? {
          currency: change.currency,
          nights: new Map<string, number>(),
        };
        nights.forEach(night => byNight.nights.set(night, change.price));
        rates.set(mapping.roomTypeId, { currency: change.currency, nights: byNight.nights });
      } else {
        const byNight = restrictions.get(mapping.roomTypeId) ?? new Map<string, RestrictionNight>();
        nights.forEach(night =>
          byNight.set(night, {
            minNightsFromArrival: change.minNightsFromArrival,
            closedToArrival: change.closedToArrival,
            closedToDeparture: change.closedToDeparture,
          }),
        );
        restrictions.set(mapping.roomTypeId, byNight);
      }
    }

    const common = { connectionId: this._id.value, establishmentId: this.#establishmentId, at: instant.toISOString() };
    for (const [roomTypeId, byNight] of availability) {
      this.record(
        ChannelAvailabilityReceivedEvent.set({
          ...common,
          roomTypeId,
          nights: sorted(byNight).map(([date, rooms]) => ({ date, rooms })),
        }),
      );
    }
    for (const [roomTypeId, { currency, nights }] of rates) {
      this.record(
        ChannelRatesReceivedEvent.set({
          ...common,
          roomTypeId,
          currency,
          nights: sorted(nights).map(([date, price]) => ({ date, price })),
        }),
      );
    }
    for (const [roomTypeId, byNight] of restrictions) {
      this.record(
        ChannelRestrictionsReceivedEvent.set({
          ...common,
          roomTypeId,
          nights: sorted(byNight).map(([date, restriction]) => ({ date, ...restriction })),
        }),
      );
    }
    return said;
  }

  /**
   * Whether a booking is one to tell: the connection is not disconnected, and the booking was never told nor noted. A booking of a
   * pending connection is one, and is noted as not told (notProven, Telling): the channel manager knows no property by its code yet.
   */
  awaits(bookingId: string): boolean {
    return this.#status !== 'disconnected' && !this.#reservations.has(bookingId);
  }

  /**
   * A booking of a unit of the type was told to the channel manager as a reservation (ReservationTold), or not told, with why: noted on
   * the activity and the booking, so that what is not told yet shows. A booking already known changes nothing.
   */
  tellReservation(booking: BookingToTell, outcome: TellingOutcome, at: Date): void {
    if (this.#reservations.has(booking.bookingId)) return;
    this.#reservations.set(booking.bookingId, {
      ...booking,
      status: outcome.told ? 'told' : 'notTold',
      reason: outcome.told ? null : outcome.reason,
    });
    this.noteTelling('reservation', booking.bookingId, booking.roomTypeId, outcome, at);
    if (!outcome.told) return;
    this.record(
      ReservationToldEvent.set({
        connectionId: this._id.value,
        bookingId: booking.bookingId,
        roomTypeId: booking.roomTypeId,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        at: at.toISOString(),
      }),
    );
  }

  /**
   * A booking told was moved to `checkIn`–`checkOut` for `total`, and the change was told (ReservationChangeTold), or not told, with why.
   * A booking not told, cancelled, or already at those dates and total changes nothing.
   */
  tellChange(
    bookingId: string,
    stay: { checkIn: string; checkOut: string; total: number },
    outcome: TellingOutcome,
    at: Date,
  ): void {
    const reservation = this.#reservations.get(bookingId);
    if (!reservation || !this.changes(bookingId, stay)) return;

    if (outcome.told) {
      Object.assign(reservation, { ...stay, status: 'changed', reason: null });
      this.record(
        ReservationChangeToldEvent.set({
          connectionId: this._id.value,
          bookingId,
          roomTypeId: reservation.roomTypeId,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          at: at.toISOString(),
        }),
      );
    }
    this.noteTelling('change', bookingId, reservation.roomTypeId, outcome, at);
  }

  /** Whether moving the booking to `stay` is one to tell: it was told, is not cancelled, and the dates or the total differ. */
  changes(bookingId: string, stay: { checkIn: string; checkOut: string; total: number }): boolean {
    const reservation = this.#reservations.get(bookingId);
    if (!reservation || reservation.status === 'notTold' || reservation.status === 'cancelled') return false;
    return (
      reservation.checkIn !== stay.checkIn || reservation.checkOut !== stay.checkOut || reservation.total !== stay.total
    );
  }

  /** Whether cancelling the booking is one to tell: it was told and is not cancelled already. */
  cancels(bookingId: string): boolean {
    const reservation = this.#reservations.get(bookingId);
    return reservation !== undefined && (reservation.status === 'told' || reservation.status === 'changed');
  }

  /** A booking told was cancelled or lapsed, and that was told (ReservationCancellationTold), or not told, with why. */
  tellCancellation(bookingId: string, outcome: TellingOutcome, at: Date): void {
    const reservation = this.#reservations.get(bookingId);
    if (!reservation || !this.cancels(bookingId)) return;

    if (outcome.told) {
      reservation.status = 'cancelled';
      reservation.reason = null;
      this.record(
        ReservationCancellationToldEvent.set({
          connectionId: this._id.value,
          bookingId,
          roomTypeId: reservation.roomTypeId,
          at: at.toISOString(),
        }),
      );
    }
    this.noteTelling('cancellation', bookingId, reservation.roomTypeId, outcome, at);
  }

  toSnapshot(): ConnectionSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      establishmentId: this.#establishmentId,
      organisationId: this.#organisationId,
      channel: this.#channel,
      propertyId: this.#propertyId,
      hotelCode: this.#hotelCode,
      status: this.#status,
      connectedAt: this.#connectedAt,
      mappings: this.#mappings.map(each => ({ ...each })),
      applied: Object.fromEntries(this.#applied),
      requestIds: this.#requestIds.map(each => ({ ...each })),
      reservations: this.reservations,
      activity: this.#activity.map(each => ({ ...each })),
    };
  }

  /** Whether an update sent at `instant` is newer than the one last applied to the night. */
  private newer(kind: ChannelChange['kind'], roomTypeId: string, night: string, instant: Date): boolean {
    const applied = this.#applied.get(key(kind, roomTypeId, night));
    return applied === undefined || new Date(applied).getTime() < instant.getTime();
  }

  /** Forgets what was applied to the nights before `today`: no update speaks of them any more. */
  private forgetBefore(today: string): void {
    for (const each of [...this.#applied.keys()]) {
      if (each.slice(-10) < today) this.#applied.delete(each);
    }
  }

  private note(
    at: Date,
    entry: Pick<ActivityEntry, 'kind' | 'subject' | 'reason' | 'nights'> & { roomTypeId?: string; bookingId?: string },
  ): void {
    this.#activity = [
      {
        at: at.toISOString(),
        kind: entry.kind,
        subject: entry.subject,
        roomTypeId: entry.roomTypeId ?? null,
        bookingId: entry.bookingId ?? null,
        nights: entry.nights,
        reason: entry.reason,
      },
      ...this.#activity,
    ].slice(0, ACTIVITY_MAX);
  }

  private noteTelling(
    subject: 'reservation' | 'change' | 'cancellation',
    bookingId: string,
    roomTypeId: string,
    outcome: TellingOutcome,
    at: Date,
  ): void {
    this.note(at, {
      kind: outcome.told ? 'told' : 'notTold',
      subject,
      bookingId,
      roomTypeId,
      reason: outcome.told ? null : outcome.reason,
      nights: 0,
    });
    if (outcome.told || outcome.reason !== GAVE_UP) return;
    this.record(
      TellingGivenUpEvent.set({
        connectionId: this._id.value,
        establishmentId: this.#establishmentId,
        organisationId: this.#organisationId,
        bookingId,
        subject,
        at: at.toISOString(),
      }),
    );
  }
}

interface RestrictionNight {
  minNightsFromArrival: number | null;
  closedToArrival: boolean | null;
  closedToDeparture: boolean | null;
}

/** When a hotel code given at `givenAt` (ISO 8601) stops proving anything. */
export function hotelCodeExpiry(givenAt: string): Date {
  return new Date(new Date(givenAt).getTime() + HOTEL_CODE_HOURS * 60 * 60 * 1000);
}

/** A hotel code as IHotelCodes draws it; any other is a programming error, never a refusal: the host does not choose it. */
function drawn(hotelCode: string): string {
  if (typeof hotelCode !== 'string' || !HOTEL_CODE.test(hotelCode)) throw new Error('A hotel code is drawn at random');
  return hotelCode;
}

function key(kind: ChannelChange['kind'], roomTypeId: string, night: string): string {
  return `${kind}|${roomTypeId}|${night}`;
}

function sorted<T>(byNight: Map<string, T>): [string, T][] {
  return [...byNight].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** A change the connection can say: a count of rooms, a price or a least number of nights that is a whole number, 0 or more. */
function valid(change: ChannelChange): boolean {
  if (change.kind === 'availability') return Number.isInteger(change.rooms) && change.rooms >= 0;
  if (change.kind === 'rates') {
    return Number.isInteger(change.price) && change.price > 0 && /^[A-Z]{3}$/.test(change.currency);
  }
  return (
    change.minNightsFromArrival === null ||
    (Number.isInteger(change.minNightsFromArrival) &&
      change.minNightsFromArrival >= 1 &&
      change.minNightsFromArrival <= 365)
  );
}
