import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { DAY_MS, nightOf, parseDay } from '@Contexts/Booking/Domain/Night';

import { CalendarConflictView, ImportedCalendarView, NightAvailability } from './CalendarReadModels';
import {
  InvalidCalendarLink,
  InvalidNightRange,
  NightCapReached,
  NightsAlreadyBooked,
  NightsNotAvailable,
  NightsNotHeld,
  NotTheListingHost,
} from './CalendarExceptions';
import {
  CalendarConflictFoundEvent,
  CalendarLinkRotatedEvent,
  ImportedNightsBlockedEvent,
  ImportedNightsReleasedEvent,
  NightRestrictionsSetEvent,
  NightsBlockedEvent,
  NightsClosedByChannelEvent,
  NightsOpenedByChannelEvent,
  OutsideCalendarsLinkedEvent,
  NightsReleasedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
  OutsideCalendarAnsweringAgainEvent,
  OutsideCalendarStoppedAnsweringEvent,
} from './CalendarEvents';
import { NightRange } from './NightRange';
import {
  NightRestriction,
  NightRestrictionChange,
  NightRestrictionSnapshot,
  meetRestrictions,
  minNightsOf,
  restrictsNothing,
} from './NightRestrictions';
import {
  OutsideCalendarFailure,
  OutsideCalendarUrls,
  OutsideEvent,
  readOutsideCalendar,
  STOPPED_ANSWERING_AFTER_MS,
} from './OutsideCalendar';

/** A night a booking took: the booking, and when its hold ends (null once it is confirmed, so it is kept for good). */
export interface BookedNightSnapshot {
  night: string;
  bookingId: string;
  /** An ISO instant while the booking is a request waiting for its host; null for a confirmed booking. */
  heldUntil: string | null;
  /** The traveller a traveller's hold keeps the night for, who may quote and book it; null for any booking. */
  heldFor?: string | null;
  /** Whether the night is a free stay's, which counts towards no city's cap (the free-hosting storm); left out, it counts. */
  uncapped?: boolean;
}

export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  hostId: string;
  /** The blocked nights, each YYYY-MM-DD. */
  blockedNights: string[];
  /** The nights taken by a booking, each with the booking that took it. */
  bookedNights: BookedNightSnapshot[];
  /** The secret address the calendar is read at (feature 95); null until one is made. */
  calendarLink?: string | null;
  /** The outside calendars the listing follows, in the order given, each with the nights its events block (feature 96). */
  outsideCalendars?: OutsideCalendarSnapshot[];
  /** The conflicts the last sweep recognised: an event shares a night with a confirmed booking (feature 97). */
  conflicts?: CalendarConflictSnapshot[];
  /** The conflicts already announced, each with the identity its notice is kept under, ever (feature 97). */
  announcedConflicts?: AnnouncedConflictSnapshot[];
  /**
   * The nights booked elsewhere that no outside event holds now (the outside-stays storm): each night a stay recorded by hand takes, with
   * its stay, and each past night an outside event held before it left its calendar, with none, kept since it was stayed.
   */
  elsewhereNights?: ElsewhereNightSnapshot[];
  /** The nights the channel manager closed, each YYYY-MM-DD, kept apart from the host's blocks (the hotel-distribution storm). */
  channelClosedNights?: string[];
  /** The nights that restrict a stay, each with its restrictions, in date order (the hotel-distribution storm). */
  restrictions?: NightRestrictionSnapshot[];
  /** As stored: a version is never trusted to be the next one. */
  version: number;
}

/**
 * A calendar's secret address is a run of at least 32 letters and digits that does not contain the listing's id, so that
 * it tells nobody which listing it is (feature 95).
 */
export function isValidCalendarLink(secret: string, listingId: string): boolean {
  return /^[A-Za-z0-9]{32,}$/.test(secret) && !secret.includes(listingId);
}

/** An outside calendar the listing follows: its address, its last fetch and last successful one, and the nights it blocks. */
export interface OutsideCalendarSnapshot {
  url: string;
  /** ISO instants; null until it happens. */
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
  /** The nights its events block, each YYYY-MM-DD, as its last successful fetch left them. */
  nights: string[];
  /** Its events as its last successful fetch read them, in the order of the file (feature 97). */
  events?: { uid: string; start: string; end: string }[];
  /**
   * When it was linked, an ISO instant; null for a link kept from before it was told, which counts from the first sweep that sees it
   * (the calendar-sync-health storm).
   */
  linkedAt?: string | null;
  /** Why its last fetch failed; null once a fetch reads it (the calendar-sync-health storm). */
  reason?: OutsideCalendarFailure | null;
  /** The outage its host was told of, while it lasts: the identity StoppedAnswering was recorded with; null when none is told. */
  outageId?: string | null;
}

/**
 * A conflict (feature 97): an event of an outside calendar, as its last successful fetch read it, shares a night with a confirmed
 * booking of the listing. `from` and `to` are the event's (YYYY-MM-DD); `checkIn` is the booking's first night when it was recognised.
 */
export interface CalendarConflictSnapshot {
  url: string;
  uid: string;
  bookingId: string;
  from: string;
  to: string;
  checkIn: string;
}

/** A night booked elsewhere: the stay recorded by hand that takes it, or null for a past night an outside event held (the outside-stays storm). */
export interface ElsewhereNightSnapshot {
  night: string;
  stayId: string | null;
}

/** An event an outside calendar holds, as its last successful fetch read it, with the calendar's address (the outside-stays storm). */
export interface FollowedEvent {
  url: string;
  uid: string;
  start: string;
  end: string;
}

/** A conflict announced once: its calendar, its event's UID and its booking, with the identity its notice is kept under (feature 97). */
export interface AnnouncedConflictSnapshot {
  url: string;
  uid: string;
  bookingId: string;
  id: string;
}

type ConflictKey = Pick<CalendarConflictSnapshot, 'url' | 'uid' | 'bookingId'>;

function sameConflict(a: ConflictKey, b: ConflictKey): boolean {
  return a.url === b.url && a.uid === b.uid && a.bookingId === b.bookingId;
}

/** A stored reason, which is one of the two or none: anything else is corrupted storage. */
function failureOf(stored: string | null): OutsideCalendarFailure | null {
  if (stored === null || stored === 'unreachable' || stored === 'notACalendar') return stored;
  throw new Error(`Corrupted outside calendar reason ${stored}`);
}

function sameRestriction(a: NightRestriction | undefined, b: NightRestriction): boolean {
  const had = a ?? { minNightsFromArrival: null, closedToArrival: false, closedToDeparture: false };
  return (
    had.minNightsFromArrival === b.minNightsFromArrival &&
    had.closedToArrival === b.closedToArrival &&
    had.closedToDeparture === b.closedToDeparture
  );
}

function ascending(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface OutsideCalendar {
  url: string;
  lastAttemptAt: Date | null;
  lastSyncAt: Date | null;
  nights: Set<string>;
  events: OutsideEvent[];
  linkedAt: Date | null;
  reason: OutsideCalendarFailure | null;
  outageId: string | null;
}

/** How far ahead an outside event blocks nights: an event running further blocks up to this many nights from today. */
export const IMPORT_HORIZON_DAYS = 3 * 366;

/** The calendar year a night falls in: a night is YYYY-MM-DD. */
function yearOf(night: string): string {
  return night.slice(0, 4);
}

interface Taken {
  bookingId: string;
  heldUntil: Date | null;
  heldFor: string | null;
  /** A free stay's night: nothing is let, so it counts towards no city's cap (the free-hosting storm). */
  uncapped: boolean;
}

/** Who asks for the nights: the traveller a hold keeps them for finds them free. Nobody named is anybody else. */
export interface Asker {
  for?: Id | null;
}

/**
 * The nights of one listing that its host has blocked: a night blocked is one no traveller may book. The host of
 * the listing is the only one who blocks or frees a night; it is the host the listing had when the calendar was
 * made, which a listing keeps for good. Blocking a blocked night, or freeing a free one, changes nothing.
 *
 * A booking takes the nights of its stay. A confirmed booking's nights are taken for good. A request holds its nights
 * until its hold ends: while it is live no one else may book, quote, search or block them; once it has run out the
 * nights are free again, at that moment, and a request declined or expired releases them. Time is a parameter.
 * A traveller's hold takes nights the same way, with its expiry, except that they stay free for its own traveller.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #hostId: Id;
  readonly #blocked: Set<string>;
  readonly #booked: Map<string, Taken>;
  #calendarLink: string | null;
  #outside: OutsideCalendar[];
  #conflicts: CalendarConflictSnapshot[];
  #announced: AnnouncedConflictSnapshot[];
  readonly #elsewhere: Map<string, string | null>;
  readonly #channelClosed: Set<string>;
  readonly #restrictions: Map<string, NightRestriction>;

  private constructor(
    id: Id,
    listingId: string,
    hostId: Id,
    blocked: Set<string>,
    booked: Map<string, Taken>,
    calendarLink: string | null,
    outside: OutsideCalendar[],
    conflicts: CalendarConflictSnapshot[],
    announced: AnnouncedConflictSnapshot[],
    version: number,
    elsewhere: Map<string, string | null> = new Map(),
    channelClosed: Set<string> = new Set(),
    restrictions: Map<string, NightRestriction> = new Map(),
  ) {
    super(id, version);
    this.#elsewhere = elsewhere;
    this.#channelClosed = channelClosed;
    this.#restrictions = restrictions;
    this.#outside = outside;
    this.#conflicts = conflicts;
    this.#announced = announced;
    this.#listingId = listingId;
    this.#hostId = hostId;
    this.#blocked = blocked;
    this.#booked = booked;
    this.#calendarLink = calendarLink;
  }

  /** A calendar of a listing with no night blocked yet. It records nothing: no night has changed. */
  static create({ listingId, hostId }: { listingId: string; hostId: Id }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, hostId, new Set(), new Map(), null, [], [], [], 0);
  }

  /** Rebuilds a calendar from storage. It records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.hostId),
      new Set(snapshot.blockedNights),
      new Map(
        snapshot.bookedNights.map(each => [
          each.night,
          {
            bookingId: each.bookingId,
            heldUntil: each.heldUntil ? new Date(each.heldUntil) : null,
            heldFor: each.heldFor ?? null,
            uncapped: each.uncapped ?? false,
          },
        ]),
      ),
      snapshot.calendarLink ?? null,
      (snapshot.outsideCalendars ?? []).map(each => ({
        url: each.url,
        lastAttemptAt: each.lastAttemptAt ? new Date(each.lastAttemptAt) : null,
        lastSyncAt: each.lastSyncAt ? new Date(each.lastSyncAt) : null,
        nights: new Set(each.nights),
        events: (each.events ?? []).map(event => ({ uid: event.uid, start: event.start, end: event.end })),
        linkedAt: each.linkedAt ? new Date(each.linkedAt) : null,
        reason: failureOf(each.reason ?? null),
        outageId: each.outageId ?? null,
      })),
      (snapshot.conflicts ?? []).map(each => ({ ...each })),
      (snapshot.announcedConflicts ?? []).map(each => ({ ...each })),
      snapshot.version,
      new Map((snapshot.elsewhereNights ?? []).map(each => [each.night, each.stayId])),
      new Set(snapshot.channelClosedNights ?? []),
      new Map(
        (snapshot.restrictions ?? []).map(each => [
          each.date,
          {
            minNightsFromArrival: each.minNightsFromArrival,
            closedToArrival: each.closedToArrival,
            closedToDeparture: each.closedToDeparture,
          },
        ]),
      ),
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  /** The host the listing had when the calendar was made, which a listing keeps for good. */
  get hostId(): Id {
    return this.#hostId;
  }

  /** Every event the outside calendars hold as their last successful fetch read it, calendar by calendar, in the order of each file. */
  outsideEvents(): FollowedEvent[] {
    return this.#outside.flatMap(calendar =>
      calendar.events.map(event => ({ url: calendar.url, uid: event.uid, start: event.start, end: event.end })),
    );
  }

  /** The secret address the calendar is read at, or null while none was made. */
  get calendarLink(): string | null {
    return this.#calendarLink;
  }

  /**
   * The secret address of the calendar, made the first time it is asked for: the `secret` given is kept when none is made
   * yet, and the one already made is answered after that, so it does not change until it is rotated. Only the host or a
   * manager of the listing has one; records nothing (feature 95).
   */
  ensureLink(by: ListingCaller, secret: string): IResult<string> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (this.#calendarLink !== null) return Result.ok(this.#calendarLink);
    if (!isValidCalendarLink(secret, this.#listingId)) return Result.fail(new InvalidCalendarLink());

    this.#calendarLink = secret;
    return Result.ok(secret);
  }

  /**
   * Replaces the secret address with `secret` at once: the one it had stops being the calendar's. Only the host or a
   * manager of the listing rotates it; records that it was rotated, never the secret itself (feature 95).
   */
  rotateLink(by: ListingCaller, secret: string): IResult<string> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (!isValidCalendarLink(secret, this.#listingId)) return Result.fail(new InvalidCalendarLink());

    this.#calendarLink = secret;
    this.record(CalendarLinkRotatedEvent.set({ listingId: this.#listingId }));
    return Result.ok(secret);
  }

  /** The addresses of the outside calendars the listing follows, in the order given (feature 96). */
  get outsideCalendarUrls(): string[] {
    return this.#outside.map(each => each.url);
  }

  /**
   * The outside calendars as a screen reads them: each address with its last fetch and last successful one (feature 96), and why its
   * last fetch failed, null once one reads it (the calendar-sync-health storm).
   */
  importedCalendars(): ImportedCalendarView[] {
    return this.#outside.map(each => ({
      url: each.url,
      lastAttemptAt: each.lastAttemptAt ? each.lastAttemptAt.toISOString() : null,
      lastSyncAt: each.lastSyncAt ? each.lastSyncAt.toISOString() : null,
      reason: each.reason,
    }));
  }

  /**
   * The host, or a manager of its organisation, gives the outside calendars the listing follows, replacing the list it had.
   * An address kept keeps its nights and its fetches; one removed frees at once the nights only its events blocked.
   * Records that they were linked, and the nights freed (feature 96).
   */
  linkOutsideCalendars(by: ListingCaller, urls: OutsideCalendarUrls, at: Date): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());

    const before = this.importedNights();
    const eventsBefore = this.eventNights();
    const kept = new Map(this.#outside.map(each => [each.url, each]));
    this.#outside = urls.value.map(
      url =>
        kept.get(url) ?? {
          url,
          lastAttemptAt: null,
          lastSyncAt: null,
          nights: new Set<string>(),
          events: [],
          linkedAt: at,
          reason: null,
          outageId: null,
        },
    );
    // An address no longer followed ends its conflicts at once; one linked again waits for the next sweep (feature 97).
    this.#conflicts = this.#conflicts.filter(conflict => this.#outside.some(each => each.url === conflict.url));
    this.record(OutsideCalendarsLinkedEvent.set({ listingId: this.#listingId, calendars: this.#outside.length }));
    this.keepPastNights(eventsBefore, at);
    this.recordImportedChange(before, at);
    return Result.ok();
  }

  /**
   * What a fetch of an outside calendar at `at` read: `body` is the answer, or null when it failed. A fetch that failed, or
   * whose body is not a calendar, changes nothing but the time of the last fetch and the reason it failed: `unreachable` when
   * there is no body, `notACalendar` when the body is not a calendar. A calendar read makes its nights follow its
   * events as they now are, from today on: a night a booking or a hold has at `at` stays theirs. Records the nights newly
   * blocked and the nights no event blocks any more. An address the listing no longer follows changes nothing (feature 96).
   *
   * A link that has gone six hours without a read at `at`, counted from its last read, or from when it was linked when it was never
   * read, has stopped answering: recorded once for the outage, which the calendar keeps; the first read after it records that it
   * answers again and ends the outage, and a read clears the reason (the calendar-sync-health storm).
   */
  syncOutsideCalendar(url: string, body: string | null, at: Date): void {
    const calendar = this.#outside.find(each => each.url === url);
    if (!calendar) return;

    calendar.lastAttemptAt = at;
    const events = body === null ? null : readOutsideCalendar(body);
    if (events === null) {
      calendar.reason = body === null ? 'unreachable' : 'notACalendar';
      this.recogniseSilence(calendar, at);
      return;
    }
    this.recogniseAnswer(calendar, at);

    const today = nightOf(at);
    const horizon = nightOf(new Date((parseDay(today) as Date).getTime() + IMPORT_HORIZON_DAYS * DAY_MS));
    const nights = new Set<string>();
    for (const event of events) {
      const first = event.start < today ? today : event.start;
      const end = event.end > horizon ? horizon : event.end;
      for (let day = parseDay(first) as Date; nightOf(day) < end; day = new Date(day.getTime() + DAY_MS)) {
        if (!this.holds(nightOf(day), at)) nights.add(nightOf(day));
      }
    }

    const before = this.importedNights();
    const eventsBefore = this.eventNights();
    calendar.lastSyncAt = at;
    calendar.nights = nights;
    calendar.events = events;
    this.keepPastNights(eventsBefore, at);
    this.recordImportedChange(before, at);
  }

  /**
   * A failed fetch at `at`: the link has stopped answering once six hours have passed since it last answered, or since it was linked
   * when it never has; told once per outage. A link kept from before its linking was told counts from this sweep.
   */
  private recogniseSilence(calendar: OutsideCalendar, at: Date): void {
    if (calendar.linkedAt === null) calendar.linkedAt = at;
    if (calendar.outageId !== null) return;
    const since = calendar.lastSyncAt ?? calendar.linkedAt;
    if (at.getTime() - since.getTime() < STOPPED_ANSWERING_AFTER_MS) return;

    calendar.outageId = Id.generate().value;
    this.record(
      OutsideCalendarStoppedAnsweringEvent.set({
        id: calendar.outageId,
        listingId: this.#listingId,
        hostId: this.#hostId.value,
        url: calendar.url,
        reason: calendar.reason ?? 'unreachable',
        lastAnsweredAt: calendar.lastSyncAt ? calendar.lastSyncAt.toISOString() : null,
      }),
    );
  }

  /** A read at `at`: the reason is cleared, and an outage told ends with the fact that the link answers again. */
  private recogniseAnswer(calendar: OutsideCalendar, at: Date): void {
    const reason = calendar.reason ?? 'unreachable';
    calendar.reason = null;
    if (calendar.outageId === null) return;

    calendar.outageId = null;
    this.record(
      OutsideCalendarAnsweringAgainEvent.set({
        id: Id.generate().value,
        listingId: this.#listingId,
        hostId: this.#hostId.value,
        url: calendar.url,
        reason,
        lastAnsweredAt: at.toISOString(),
      }),
    );
  }

  /** Every night of every event the outside calendars hold as last read, past ones included: nights booked elsewhere (the outside-stays storm). */
  private eventNights(): Set<string> {
    const nights = new Set<string>();
    for (const calendar of this.#outside) {
      for (const event of calendar.events) {
        for (
          let day = parseDay(event.start) as Date;
          nightOf(day) < event.end;
          day = new Date(day.getTime() + DAY_MS)
        ) {
          nights.add(nightOf(day));
        }
      }
    }
    return nights;
  }

  /**
   * A past night an outside event held before `at` and none holds now was stayed: it stays booked elsewhere, so that the city's cap counts
   * it when its event leaves the calendar (the outside-stays storm). A night to come that no event holds any more was cancelled elsewhere.
   */
  private keepPastNights(before: Set<string>, at: Date): void {
    const today = nightOf(at);
    const after = this.eventNights();
    for (const night of before) {
      if (night < today && !after.has(night) && !this.#elsewhere.has(night)) this.#elsewhere.set(night, null);
    }
  }

  /** The nights booked elsewhere: every night an outside event holds as last read, and every night kept or taken by a stay recorded by hand. */
  private nightsElsewhere(): Set<string> {
    const nights = this.eventNights();
    this.#elsewhere.forEach((_, night) => nights.add(night));
    return nights;
  }

  /**
   * A stay the host records by hand takes the nights of its range, all or none, as a host's block would (the outside-stays storm): a
   * night blocked, held, taken or booked elsewhere at `at` refuses them all. Records nothing: the stay records that it was recorded.
   */
  takeElsewhere(stayId: string, nights: string[], at: Date): IResult<undefined> {
    if (!this.givesEveryNight(nights, at)) return Result.fail(new NightsNotAvailable());
    nights.forEach(night => this.#elsewhere.set(night, stayId));
    return Result.ok();
  }

  /** The nights a stay recorded by hand took are free again: it was cancelled. Records nothing; answers whether any was freed. */
  freeElsewhere(stayId: string): boolean {
    const freed = [...this.#elsewhere].filter(([, id]) => id === stayId).map(([night]) => night);
    freed.forEach(night => this.#elsewhere.delete(night));
    return freed.length > 0;
  }

  /** The nights some outside calendar's event blocks. */
  private importedNights(): Set<string> {
    const nights = new Set<string>();
    this.#outside.forEach(each => each.nights.forEach(night => nights.add(night)));
    return nights;
  }

  /** Records the nights an outside event blocks now and none did `before`, and those, from today on, none blocks any more. */
  private recordImportedChange(before: Set<string>, at: Date): void {
    const after = this.importedNights();
    const today = nightOf(at);
    const blocked = [...after].filter(night => !before.has(night)).sort();
    const released = [...before].filter(night => !after.has(night) && night >= today).sort();
    if (blocked.length > 0) {
      this.record(
        ImportedNightsBlockedEvent.set({
          listingId: this.#listingId,
          from: blocked[0],
          to: blocked[blocked.length - 1],
          nights: blocked.length,
        }),
      );
    }
    if (released.length > 0) {
      this.record(
        ImportedNightsReleasedEvent.set({
          listingId: this.#listingId,
          from: released[0],
          to: released[released.length - 1],
          nights: released.length,
        }),
      );
    }
  }

  /** The host of the listing, or a manager of its organisation, acts on its calendar; a viewer and anyone else do not. */
  private actsForHost(by: ListingCaller): boolean {
    return this.#hostId.equals(by.id) || by.managesOrganisation;
  }

  /** The host blocks the nights of the range. Nights already blocked stay blocked, and record nothing when none changed. */
  block(by: ListingCaller, range: NightRange, at: Date): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (range.nights().some(night => this.holds(night, at) || this.takenElsewhere(night)))
      return Result.fail(new NightsAlreadyBooked());

    const fresh = range.nights().filter(night => !this.#blocked.has(night));
    if (fresh.length === 0) return Result.ok();

    fresh.forEach(night => {
      this.#blocked.add(night);
      // A hold that has run out is no longer one: the night is the host's now.
      this.#booked.delete(night);
    });
    this.record(NightsBlockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /** The host frees the nights of the range. Nights not blocked stay free, and record nothing when none changed. */
  unblock(by: ListingCaller, range: NightRange): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());

    const blocked = range.nights().filter(night => this.#blocked.has(night));
    if (blocked.length === 0) return Result.ok();

    blocked.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /**
   * A booking takes the nights of its stay, all or none: a night blocked by the host or held or taken at `at` refuses the
   * whole stay. `heldUntil` is when a request's hold ends; a confirmed booking takes its nights with none. A
   * traveller's hold takes them with `heldFor`, the traveller, for whom they stay free; and a booking `for` that
   * traveller takes nights their own hold keeps. It records that they were taken.
   */
  take(
    bookingId: Id,
    nights: string[],
    {
      heldUntil = null,
      heldFor = null,
      at,
      for: asker = null,
      nightCap = null,
      uncapped = false,
    }: {
      heldUntil?: Date | null;
      heldFor?: Id | null;
      at: Date;
      nightCap?: number | null;
      /** A free stay: its nights count towards no city's cap, and none refuses them (the free-hosting storm). */
      uncapped?: boolean;
    } & Asker,
  ): IResult<undefined> {
    if (!this.givesEveryNight(nights, at, { for: asker })) return Result.fail(new NightsNotAvailable());
    const restricted = this.meetsRestrictions(nights);
    if (restricted.isFailure()) return restricted;
    // A confirmed booking's nights count against the city's cap; a request's do not, until it is accepted (feature 93).
    if (heldUntil === null && !uncapped && !this.withinNightCap(nights, nightCap))
      return Result.fail(new NightCapReached());

    nights.forEach(night =>
      this.#booked.set(night, {
        bookingId: bookingId.value,
        heldUntil,
        heldFor: heldFor ? heldFor.value : null,
        uncapped,
      }),
    );

    this.record(
      NightsTakenEvent.set({
        listingId: this.#listingId,
        bookingId: bookingId.value,
        from: nights[0],
        to: nights[nights.length - 1],
      }),
    );
    return Result.ok();
  }

  /**
   * The request is accepted: its nights are kept for good. Refused when the booking holds none, or a hold of it has run
   * out at `at`: a request past its time is not kept, and nor is one whose nights would pass `nightCap` in a year. Records nothing;
   * the booking records that it was accepted.
   */
  keep(bookingId: Id, at: Date, nightCap: number | null = null): IResult<undefined> {
    const mine = [...this.#booked].filter(([, taken]) => taken.bookingId === bookingId.value);
    const runOut = mine.some(([, taken]) => taken.heldUntil !== null && taken.heldUntil.getTime() <= at.getTime());
    if (mine.length === 0 || runOut) return Result.fail(new NightsNotHeld());
    // The restrictions are those of the nights when the host accepts: a request that no longer meets them is not kept.
    const restricted = this.meetsRestrictions(mine.map(([night]) => night).sort(ascending));
    if (restricted.isFailure()) return restricted;
    // Accepting confirms the nights: they count against the city's cap for their years, as a confirmed booking's do (feature 93).
    // A free stay's nights count towards no cap (the free-hosting storm).
    const uncapped = mine.every(([, taken]) => taken.uncapped);
    if (
      !uncapped &&
      !this.withinNightCap(
        mine.map(([night]) => night),
        nightCap,
      )
    )
      return Result.fail(new NightCapReached());

    mine.forEach(([night]) =>
      this.#booked.set(night, { bookingId: bookingId.value, heldUntil: null, heldFor: null, uncapped }),
    );
    return Result.ok();
  }

  /**
   * The nights a request held are freed: it was declined, or it expired. Only a hold is released; a confirmed booking's
   * nights are never freed, unless `kept` says the booking was cancelled, the one case where a taken night is released.
   * Records that they were freed, and returns whether any night was: a release that frees nothing records nothing.
   */
  release(bookingId: Id, { kept = false }: { kept?: boolean } = {}): boolean {
    const freed = [...this.#booked]
      .filter(([, taken]) => taken.bookingId === bookingId.value && (kept || taken.heldUntil !== null))
      .map(([night]) => night)
      .sort();
    if (freed.length === 0) return false;

    freed.forEach(night => this.#booked.delete(night));
    this.record(
      NightsReleasedEvent.set({
        listingId: this.#listingId,
        bookingId: bookingId.value,
        from: freed[0],
        to: freed[freed.length - 1],
      }),
    );
    return true;
  }

  /**
   * Whether none of the given nights is blocked by the host or held or taken by a booking at `at`. A night a traveller's
   * hold keeps is free `for` that traveller, and for them only.
   */
  givesEveryNight(nights: string[], at: Date, { for: asker = null }: Asker = {}): boolean {
    const imported = this.importedNights();
    return nights.every(
      night =>
        !this.#blocked.has(night) &&
        !imported.has(night) &&
        !this.takenElsewhere(night) &&
        !this.#channelClosed.has(night) &&
        !this.holds(night, at, asker),
    );
  }

  /** Whether a stay recorded by hand takes the night (the outside-stays storm). */
  private takenElsewhere(night: string): boolean {
    return typeof this.#elsewhere.get(night) === 'string';
  }

  /**
   * Each of the given nights, in the order given, with whether it may be booked at `at`, and `import` as its source when an
   * outside calendar's event blocks it (feature 96), `channel` when the channel manager closed it (the hotel-distribution storm); a night
   * that restricts a stay carries its restrictions.
   */
  availability(nights: string[], at: Date): NightAvailability[] {
    const imported = this.importedNights();
    return nights.map(date => {
      const restriction = this.#restrictions.get(date);
      return {
        date,
        available:
          !this.#blocked.has(date) &&
          !imported.has(date) &&
          !this.takenElsewhere(date) &&
          !this.#channelClosed.has(date) &&
          !this.holds(date, at),
        source: imported.has(date) ? 'import' : this.#channelClosed.has(date) ? 'channel' : null,
        ...(restriction ? { restrictions: { ...restriction } } : {}),
      };
    });
  }

  /** The nights the channel manager closed, in date order (the hotel-distribution storm). */
  get channelClosedNights(): string[] {
    return [...this.#channelClosed].sort(ascending);
  }

  /** The restrictions of a night, or none (the hotel-distribution storm). */
  restrictionOf(night: string): NightRestriction | undefined {
    const restriction = this.#restrictions.get(night);
    return restriction ? { ...restriction } : undefined;
  }

  /**
   * The channel manager closes nights of the listing, a unit of a hotel's room type (the hotel-distribution storm): they are kept apart
   * from the host's blocks, as imported nights are, and no traveller may book them; only the channel manager opens them. A night a booking
   * took stays the booking's: the booking stands. Nights before today, and nights it closed already, change nothing. Records
   * NightsClosedByChannel when any night was newly closed.
   */
  closeByChannel(nights: string[], at: Date): void {
    const today = nightOf(at);
    const fresh = [...new Set(nights)]
      .filter(night => night >= today && !this.#channelClosed.has(night))
      .sort(ascending);
    this.forgetChannelNightsBefore(today);
    if (fresh.length === 0) return;
    fresh.forEach(night => this.#channelClosed.add(night));
    this.record(NightsClosedByChannelEvent.set({ listingId: this.#listingId, nights: fresh }));
  }

  /**
   * The channel manager opens nights it had closed (the hotel-distribution storm); a night it did not close — the host's block, an
   * imported night — stays as it is. Records NightsOpenedByChannel when any night was opened.
   */
  openByChannel(nights: string[], at: Date): void {
    this.forgetChannelNightsBefore(nightOf(at));
    const opened = [...new Set(nights)].filter(night => this.#channelClosed.has(night)).sort(ascending);
    if (opened.length === 0) return;
    opened.forEach(night => this.#channelClosed.delete(night));
    this.record(NightsOpenedByChannelEvent.set({ listingId: this.#listingId, nights: opened }));
  }

  /**
   * The host, a manager of its organisation, or the channel manager on the host's behalf, sets the restrictions of some nights (the
   * hotel-distribution storm): what a change gives replaces what the night had, what it leaves out is kept. A least number of nights is
   * a whole number from 1 to 365, or none; anything else refuses every change. Nights before today change nothing. Records
   * NightRestrictionsSet with the nights whose restrictions changed, and nothing when none did.
   */
  restrict(by: ListingCaller, changes: NightRestrictionChange[], at: Date): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    const today = nightOf(at);

    const next = new Map<string, NightRestriction>();
    for (const change of changes) {
      if (parseDay(change.date) === null) return Result.fail(new InvalidNightRange(change.date, change.date));
      const minNights =
        change.minNightsFromArrival === undefined ? Result.ok(undefined) : minNightsOf(change.minNightsFromArrival);
      if (minNights.isFailure()) return Result.fail(minNights.error);
      if (change.date < today) continue;

      const had = next.get(change.date) ??
        this.#restrictions.get(change.date) ?? {
          minNightsFromArrival: null,
          closedToArrival: false,
          closedToDeparture: false,
        };
      next.set(change.date, {
        minNightsFromArrival: minNights.data === undefined ? had.minNightsFromArrival : minNights.data,
        closedToArrival: change.closedToArrival ?? had.closedToArrival,
        closedToDeparture: change.closedToDeparture ?? had.closedToDeparture,
      });
    }

    const changed = [...next]
      .filter(([date, restriction]) => !sameRestriction(this.#restrictions.get(date), restriction))
      .sort(([a], [b]) => ascending(a, b));
    [...this.#restrictions.keys()].filter(night => night < today).forEach(night => this.#restrictions.delete(night));
    if (changed.length === 0) return Result.ok();

    changed.forEach(([date, restriction]) =>
      restrictsNothing(restriction) ? this.#restrictions.delete(date) : this.#restrictions.set(date, restriction),
    );
    this.record(
      NightRestrictionsSetEvent.set({
        listingId: this.#listingId,
        nights: changed.map(([date, restriction]) => ({ date, ...restriction })),
      }),
    );
    return Result.ok();
  }

  /** Whether a stay of these nights meets the restrictions of its arrival and departure days, refused by the name of the one it breaks. */
  meetsRestrictions(nights: string[]): IResult<undefined> {
    return meetRestrictions(nights, night => this.#restrictions.get(night));
  }

  private forgetChannelNightsBefore(today: string): void {
    [...this.#channelClosed].filter(night => night < today).forEach(night => this.#channelClosed.delete(night));
  }

  /**
   * The nights a confirmed booking takes in a calendar year, by the dates of the bookings as they stand: a request's hold is not
   * one. Records nothing (feature 93).
   */
  confirmedNightsIn(year: string): number {
    return [...this.#booked].filter(
      ([night, taken]) => taken.heldUntil === null && !taken.uncapped && yearOf(night) === year,
    ).length;
  }

  /**
   * What the nights of the range say of occupancy: how many are not blocked by the host, which are the nights a booking
   * may take, and how many of those a confirmed booking takes. A confirmed night is one taken with no hold; a night a
   * request or a traveller's hold keeps is neither. Records nothing.
   */
  /**
   * The nights a stay taken elsewhere takes in a calendar year that no confirmed booking here takes (the outside-stays storm): with
   * `confirmedNightsIn`, the nights the city's cap counts. Records nothing.
   */
  elsewhereNightsIn(year: string): number {
    return [...this.nightsElsewhere()].filter(night => yearOf(night) === year && !this.confirmedHere(night)).length;
  }

  /** Whether a confirmed booking that counts towards the city's cap takes the night. */
  private confirmedHere(night: string): boolean {
    const taken = this.#booked.get(night);
    return taken !== undefined && taken.heldUntil === null && !taken.uncapped;
  }

  /**
   * What the nights of the range say of the host's occupancy (the outside-stays storm): how many are not blocked by the host, how many of
   * those a confirmed booking takes, and how many a stay taken elsewhere takes and no confirmed booking. Records nothing.
   */
  hostOccupancy(nights: string[]): { available: number; booked: number; elsewhere: number } {
    const elsewhere = this.nightsElsewhere();
    const open = nights.filter(night => !this.#blocked.has(night) || elsewhere.has(night));
    const booked = open.filter(night => this.#booked.get(night)?.heldUntil === null).length;
    const outside = open.filter(night => elsewhere.has(night) && this.#booked.get(night)?.heldUntil !== null).length;
    return { available: open.length, booked, elsewhere: outside };
  }

  occupancy(nights: string[]): { notBlocked: number; confirmed: number } {
    const imported = this.importedNights();
    const open = nights.filter(
      night => !this.#blocked.has(night) && !imported.has(night) && !this.#channelClosed.has(night),
    );
    const confirmed = open.filter(night => this.#booked.get(night)?.heldUntil === null).length;
    return { notBlocked: open.length, confirmed };
  }

  /**
   * The sweep recognises the conflicts as they stand (feature 97): an event of an outside calendar, as its last successful fetch read
   * it, that shares a night with a confirmed booking of the listing. Each conflict is announced once, for its calendar, its event's
   * UID and its booking, ever: the first time it is recognised it is recorded with an identity of its own, kept for that key, and it
   * is never recorded again, however the event moves, leaves the booking's nights and comes back, or a sweep runs again. A request
   * accepted after the last sweep is one from the next sweep. Records CalendarConflictFound for each new one.
   */
  recogniseConflicts(): void {
    this.#conflicts = this.overlappingEvents();
    for (const conflict of this.#conflicts) {
      if (this.#announced.some(each => sameConflict(each, conflict))) continue;

      const id = Id.generate().value;
      this.#announced.push({ url: conflict.url, uid: conflict.uid, bookingId: conflict.bookingId, id });
      this.record(
        CalendarConflictFoundEvent.set({
          id,
          listingId: this.#listingId,
          hostId: this.#hostId.value,
          bookingId: conflict.bookingId,
          url: conflict.url,
          uid: conflict.uid,
          from: conflict.from,
          to: conflict.to,
        }),
      );
    }
  }

  /**
   * The conflicts as they are now (feature 97): each one the sweep recognised, while its booking is still confirmed on a night its
   * event runs over. A booking that is cancelled, lapsed or moved off those nights is no conflict at once; an event that moved or went
   * or an address unlinked is so from the sweep that saw it. Ordered by the booking's check-in, then by UID. Records nothing.
   */
  calendarConflicts(): CalendarConflictView[] {
    return this.#conflicts
      .filter(conflict => this.confirmedOver(conflict.bookingId, conflict.from, conflict.to))
      .map(conflict => ({
        view: {
          bookingId: conflict.bookingId,
          url: conflict.url,
          uid: conflict.uid,
          from: conflict.from,
          to: conflict.to,
        },
        checkIn: this.checkInOf(conflict.bookingId),
      }))
      .sort((a, b) => ascending(a.checkIn, b.checkIn) || ascending(a.view.uid, b.view.uid))
      .map(each => each.view);
  }

  /** Every event the outside calendars hold as their last fetch read it, once per address, UID and booking, that shares a night with a confirmed booking. */
  private overlappingEvents(): CalendarConflictSnapshot[] {
    const found: CalendarConflictSnapshot[] = [];
    for (const calendar of this.#outside) {
      for (const event of calendar.events) {
        const bookings = new Set(
          [...this.#booked]
            .filter(([night, taken]) => taken.heldUntil === null && night >= event.start && night < event.end)
            .map(([, taken]) => taken.bookingId),
        );
        for (const bookingId of [...bookings].sort()) {
          const conflict = { url: calendar.url, uid: event.uid, bookingId };
          if (found.some(each => sameConflict(each, conflict))) continue;
          found.push({ ...conflict, from: event.start, to: event.end, checkIn: this.checkInOf(bookingId) });
        }
      }
    }
    return found;
  }

  /** Whether a confirmed booking takes a night in [from, to) now. */
  private confirmedOver(bookingId: string, from: string, to: string): boolean {
    return [...this.#booked].some(
      ([night, taken]) => taken.heldUntil === null && taken.bookingId === bookingId && night >= from && night < to,
    );
  }

  /** The first night a confirmed booking takes, or an empty text when it takes none. */
  private checkInOf(bookingId: string): string {
    const nights = [...this.#booked]
      .filter(([, taken]) => taken.heldUntil === null && taken.bookingId === bookingId)
      .map(([night]) => night)
      .sort(ascending);
    return nights[0] ?? '';
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      hostId: this.#hostId.value,
      blockedNights: [...this.#blocked].sort(),
      bookedNights: [...this.#booked]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([night, taken]) => ({
          night,
          bookingId: taken.bookingId,
          heldUntil: taken.heldUntil ? taken.heldUntil.toISOString() : null,
          ...(taken.heldFor !== null ? { heldFor: taken.heldFor } : {}),
          ...(taken.uncapped ? { uncapped: true } : {}),
        })),
      calendarLink: this.#calendarLink,
      outsideCalendars: this.#outside.map(each => ({
        url: each.url,
        lastAttemptAt: each.lastAttemptAt ? each.lastAttemptAt.toISOString() : null,
        lastSyncAt: each.lastSyncAt ? each.lastSyncAt.toISOString() : null,
        nights: [...each.nights].sort(),
        events: each.events.map(event => ({ uid: event.uid, start: event.start, end: event.end })),
        linkedAt: each.linkedAt ? each.linkedAt.toISOString() : null,
        reason: each.reason,
        outageId: each.outageId,
      })),
      conflicts: this.#conflicts.map(each => ({ ...each })),
      announcedConflicts: this.#announced.map(each => ({ ...each })),
      elsewhereNights: [...this.#elsewhere]
        .sort(([a], [b]) => ascending(a, b))
        .map(([night, stayId]) => ({ night, stayId })),
      channelClosedNights: this.channelClosedNights,
      restrictions: [...this.#restrictions]
        .sort(([a], [b]) => ascending(a, b))
        .map(([date, restriction]) => ({ date, ...restriction })),
      version: this.version,
    };
  }

  /**
   * Whether confirming the given nights keeps every calendar year they fall in within the cap: the nights confirmed in it already,
   * and these. Nothing is capped when there is no cap (null). The nights given are not yet confirmed, so none is counted twice.
   */
  private withinNightCap(nights: string[], nightCap: number | null): boolean {
    if (nightCap === null) return true;
    const years = [...new Set(nights.map(yearOf))];
    // The nights booked elsewhere count beside Port Ouvert's own, since it is the same home; a night counts once (the outside-stays storm).
    const elsewhere = this.nightsElsewhere();
    return years.every(year => {
      const counted = new Set([...elsewhere].filter(night => yearOf(night) === year));
      this.#booked.forEach((_, night) => {
        if (yearOf(night) === year && this.confirmedHere(night)) counted.add(night);
      });
      nights.filter(night => yearOf(night) === year).forEach(night => counted.add(night));
      return counted.size <= nightCap;
    });
  }

  /**
   * Whether a night is taken at `at`: a confirmed booking's night always is; a request's or a traveller's hold's only
   * while it runs, and a traveller's hold never for the traveller it keeps the night for.
   */
  private holds(night: string, at: Date, asker: Id | null = null): boolean {
    const taken = this.#booked.get(night);
    if (taken === undefined) return false;
    if (taken.heldFor !== null && asker !== null && taken.heldFor === asker.value) return false;
    return taken.heldUntil === null || taken.heldUntil.getTime() > at.getTime();
  }
}
