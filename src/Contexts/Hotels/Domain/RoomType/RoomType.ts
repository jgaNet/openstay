import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { EstablishmentActor, mayChange } from '@Contexts/Hotels/Domain/Actor';
import { NotAnEstablishmentManager, NotEnoughFreeUnits } from '@Contexts/Hotels/Domain/HotelsExceptions';
import { NightState, Nights, dayOf, freeUnits } from '@Contexts/Hotels/Domain/Nights';
import { RoomTypeTranslation, withTranslation } from '@Contexts/Hotels/Domain/Translations';

import { RoomTypeSnapshot } from './DTOs';
import {
  RoomTypeAddedEvent,
  RoomTypeDescribedEvent,
  RoomTypePriceSetEvent,
  RoomTypeRatesSetEvent,
  RoomTypeRestrictionsSetEvent,
  RoomTypeTranslatedEvent,
  UnitAttachedEvent,
  UnitsClosedByChannelEvent,
  UnitsOpenedByChannelEvent,
  UnitDetachedEvent,
  UnitsAddedEvent,
  UnitsBlockedEvent,
} from './RoomTypeEvents';
import {
  ListingAlreadyAUnit,
  ListingArchived,
  ListingNotInOrganisation,
  NotAUnitOfTheType,
  TooManyUnits,
} from './RoomTypeExceptions';
import { RoomTypeDetails } from './RoomTypeRules';

/** The establishment a room type is added to, as it stands when the type is added. */
export interface EstablishmentTerms {
  id: string;
  organisationId: string;
  hostId: string;
  city: string;
  country: string;
  currency: string;
}

/** A listing asked to become a unit, as Listings says it: whose organisation it is in, and whether it is archived. */
export interface CandidateListing {
  id: string;
  organisationId: string | null;
  archived: boolean;
}

/** Where the units of a room type are placed: their establishment's point on the map, in degrees. */
export interface UnitsLocation {
  latitude: number;
  longitude: number;
}

/** A room type has this many units at most. */
export const UNITS_MAX = 200;

/**
 * A kind of room an establishment lets (ADR 109): its name, description, capacity and nightly price, and its units, each an ordinary
 * listing kept out of the search on its own, known here by its listing's id only. The type is the consistency boundary of its units:
 * a listing is added, attached or detached here, and here only. Units are made in a batch, each born with an id generated here and
 * announced in UnitsAdded, so that Listings drafts it on that id (DOMAIN-IDENTITY); the type prices every unit (RoomTypePriceSet), and
 * blocks a few of them for some nights, choosing those free on every night (UnitsBlocked), and describes every unit as it is described
 * (RoomTypeDescribed). Whether a night is free is never decided here:
 * each unit's calendar decides, and the choice reads it. The organisation's owner and managers change a type; its viewers read it.
 */
export class RoomType extends AggregateRoot {
  readonly #establishmentId: string;
  readonly #organisationId: string;
  readonly #hostId: string;
  readonly #city: string;
  readonly #country: string;
  readonly #currency: string;
  readonly #addedAt: string;
  #language: string | null;
  #details: RoomTypeDetails;
  #nightlyPrice: number;
  #unitIds: string[];
  #translations: RoomTypeTranslation[];
  #channelClosed: Map<string, Set<string>>;

  private constructor(id: Id, version: number, s: Omit<RoomTypeSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#establishmentId = s.establishmentId;
    this.#organisationId = s.organisationId;
    this.#hostId = s.hostId;
    this.#city = s.city;
    this.#country = s.country;
    this.#currency = s.currency;
    this.#addedAt = s.addedAt;
    this.#language = s.language ?? null;
    this.#details = { name: s.name, description: s.description, capacity: s.capacity };
    this.#nightlyPrice = s.nightlyPrice;
    this.#unitIds = [...s.unitIds];
    this.#translations = (s.translations ?? []).map(each => ({ ...each }));
    this.#channelClosed = new Map(
      Object.entries(s.channelClosed ?? {})
        .filter(([, nights]) => nights.length > 0)
        .map(([unitId, nights]) => [unitId, new Set(nights)]),
    );
  }

  /**
   * Adds a room type to the establishment, with no unit yet: the actor is the owner or a manager of the establishment's organisation.
   * Named `addType`, not `add`, so that a set's `add()` in a handler is never read as this factory.
   */
  static addType(input: {
    establishment: EstablishmentTerms;
    by: EstablishmentActor;
    details: RoomTypeDetails;
    nightlyPrice: number;
    /** The language its name and description are written in, checked (`checkRoomTypeLanguage`); left out, none. */
    language?: string | null;
    at: Date;
  }): IResult<RoomType> {
    if (!mayChange(input.by)) return Result.fail(new NotAnEstablishmentManager());

    const at = input.at.toISOString();
    const { establishment } = input;
    const roomType = new RoomType(Id.generate(), 0, {
      establishmentId: establishment.id,
      organisationId: establishment.organisationId,
      hostId: establishment.hostId,
      ...input.details,
      language: input.language ?? null,
      nightlyPrice: input.nightlyPrice,
      city: establishment.city,
      country: establishment.country,
      currency: establishment.currency,
      unitIds: [],
      translations: [],
      addedAt: at,
    });
    roomType.record(
      RoomTypeAddedEvent.set({
        roomTypeId: roomType._id.value,
        establishmentId: establishment.id,
        by: input.by.id.value,
        at,
      }),
    );
    return Result.ok(roomType);
  }

  /** Rebuilds a room type from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: RoomTypeSnapshot): RoomType {
    const { id, version, ...rest } = snapshot;
    if (!Array.isArray(rest.unitIds) || new Set(rest.unitIds).size !== rest.unitIds.length) {
      throw new Error(`Corrupted room type ${id}`);
    }
    if (!Number.isInteger(rest.capacity) || !Number.isInteger(rest.nightlyPrice)) {
      throw new Error(`Corrupted room type ${id}`);
    }
    return new RoomType(new Id(id), version, rest);
  }

  get establishmentId(): string {
    return this.#establishmentId;
  }

  get organisationId(): string {
    return this.#organisationId;
  }

  /** The language its name and description are written in, which its units take; null when none was given. */
  get language(): string | null {
    return this.#language;
  }

  /** Its name and description in the languages other than its own, in the order they were first written: a copy. */
  get translations(): RoomTypeTranslation[] {
    return this.#translations.map(each => ({ ...each }));
  }

  get capacity(): number {
    return this.#details.capacity;
  }

  /** The listing ids of its units, in their order: a copy. */
  get unitIds(): string[] {
    return [...this.#unitIds];
  }

  /**
   * Its owner or a manager says again what the type says of itself: its name, description and capacity, which every unit takes as its
   * listing's title, text and capacity (RoomTypeDescribed names the units it has now, the room-type-description storm).
   */
  describeType(by: EstablishmentActor, details: RoomTypeDetails, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());

    this.#details = details;
    this.record(
      RoomTypeDescribedEvent.set({
        roomTypeId: this._id.value,
        establishmentId: this.#establishmentId,
        unitIds: [...this.#unitIds],
        name: details.name,
        description: details.description,
        capacity: details.capacity,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager writes the type's name and description in a language (the hotel-translations storm), which every unit takes
   * (RoomTypeTranslated names the units it has now; a unit added later is drafted with it). In the type's own language they are its own
   * name and description; in another, that language's text is replaced, or written if it had none. The same text again records nothing.
   */
  translateType(by: EstablishmentActor, translation: RoomTypeTranslation, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());

    const { language, name, description } = translation;
    const ownText = name === this.#details.name && description === this.#details.description;
    if (this.#language === null && ownText) {
      // A type added before it had a language: its own text written in a language says which language it is in.
      this.#language = language;
      this.#translations = this.#translations.filter(each => each.language !== language);
    } else if (language === this.#language) {
      if (ownText) return Result.ok(this._id.value);
      this.#details = { ...this.#details, name, description };
    } else {
      const had = this.#translations.find(each => each.language === language);
      if (had && had.name === name && had.description === description) return Result.ok(this._id.value);
      this.#translations = withTranslation(this.#translations, { language, name, description });
    }
    this.record(
      RoomTypeTranslatedEvent.set({
        roomTypeId: this._id.value,
        establishmentId: this.#establishmentId,
        unitIds: [...this.#unitIds],
        language,
        name,
        description,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager sets the nightly price of the type: the price of a night of every unit, which the units' prices follow
   * (RoomTypePriceSet names them). A unit is never priced on its own here.
   */
  setPrice(by: EstablishmentActor, nightlyPrice: number, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());

    this.#nightlyPrice = nightlyPrice;
    this.record(
      RoomTypePriceSetEvent.set({
        roomTypeId: this._id.value,
        unitIds: [...this.#unitIds],
        nightlyPrice,
        currency: this.#currency,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager adds `count` units in one batch, each a listing born with an id generated here, after the units the type
   * has; a type has UNITS_MAX units at most. Each is placed at `location`, the establishment's point when the command read it (null
   * while it has none). Answers the new units' ids, in their order.
   */
  addUnits(by: EstablishmentActor, count: number, location: UnitsLocation | null, at: Date): IResult<string[]> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#unitIds.length + count > UNITS_MAX) return Result.fail(new TooManyUnits(this.#unitIds.length + count));

    const unitIds = Array.from({ length: count }, () => Id.generate().value);
    this.#unitIds = [...this.#unitIds, ...unitIds];
    this.record(
      UnitsAddedEvent.set({
        roomTypeId: this._id.value,
        establishmentId: this.#establishmentId,
        organisationId: this.#organisationId,
        hostId: this.#hostId,
        addedBy: by.id.value,
        unitIds,
        title: this.#details.name,
        description: this.#details.description,
        language: this.#language,
        translations: this.translations,
        capacity: this.#details.capacity,
        nightlyPrice: this.#nightlyPrice,
        currency: this.#currency,
        city: this.#city,
        country: this.#country,
        location: location ? { latitude: location.latitude, longitude: location.longitude } : null,
        at: at.toISOString(),
      }),
    );
    return Result.ok(unitIds);
  }

  /**
   * Its owner or a manager attaches a listing the organisation already has, as the type's last unit. The listing is in the
   * establishment's organisation, not archived, and a unit of no type yet (`alreadyAUnit` says whether it is one of any type). It is
   * placed at `location`, the establishment's point when the command read it (null while it has none).
   */
  attachUnit(
    by: EstablishmentActor,
    listing: CandidateListing,
    alreadyAUnit: boolean,
    location: UnitsLocation | null,
    at: Date,
  ): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (listing.organisationId !== this.#organisationId) return Result.fail(new ListingNotInOrganisation(listing.id));
    if (listing.archived) return Result.fail(new ListingArchived(listing.id));
    if (alreadyAUnit || this.#unitIds.includes(listing.id)) return Result.fail(new ListingAlreadyAUnit(listing.id));
    if (this.#unitIds.length + 1 > UNITS_MAX) return Result.fail(new TooManyUnits(this.#unitIds.length + 1));

    this.#unitIds = [...this.#unitIds, listing.id];
    this.record(
      UnitAttachedEvent.set({
        roomTypeId: this._id.value,
        listingId: listing.id,
        location: location ? { latitude: location.latitude, longitude: location.longitude } : null,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(listing.id);
  }

  /** Its owner or a manager detaches one of the type's units: the listing is a listing on its own again. */
  detachUnit(by: EstablishmentActor, listingId: string, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (!this.#unitIds.includes(listingId)) return Result.fail(new NotAUnitOfTheType(listingId));

    this.#unitIds = this.#unitIds.filter(each => each !== listingId);
    this.record(
      UnitDetachedEvent.set({ roomTypeId: this._id.value, listingId, by: by.id.value, at: at.toISOString() }),
    );
    return Result.ok(listingId);
  }

  /**
   * Its owner or a manager blocks `count` units for the nights: the first units, in the type's order, that their calendars say are free
   * on every night (`states`, by unit, read when the command runs). Fewer free than asked refuses it by name. Answers the units chosen.
   */
  blockUnits(
    by: EstablishmentActor,
    count: number,
    nights: Nights,
    states: Map<string, NightState[]>,
    at: Date,
  ): IResult<string[]> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    const free = freeUnits(this.#unitIds, states);
    if (free.length < count) return Result.fail(new NotEnoughFreeUnits(count, free.length));

    const unitIds = free.slice(0, count);
    this.record(
      UnitsBlockedEvent.set({
        roomTypeId: this._id.value,
        unitIds,
        from: nights.from,
        to: nights.to,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(unitIds);
  }

  /**
   * The channel manager says how many rooms of the type are free on each night (ADR 151, the hotel-distribution storm). On a night where
   * it says `rooms` are free and the type has u units, u − rooms units are closed by the channel manager, a unit booked on Port Ouvert
   * counting as one closed, and so does a unit the hotel blocked: first those it closed already, then those free, the last units in the
   * type's order first. A unit it had closed and no longer needs is opened; it never opens a night it did not close, and a unit the
   * hotel blocked is neither chosen nor opened. Whether a unit is free or booked is what its calendar says now (`states`, by unit, in the order of `nights`). Nights before
   * today change nothing and are forgotten. Records UnitsClosedByChannel and UnitsOpenedByChannel, each with the units and their nights,
   * when any changed.
   */
  followChannelAvailability(
    nights: { date: string; rooms: number }[],
    states: Map<string, NightState[]>,
    at: Date,
  ): void {
    const today = dayOf(at);
    this.forgetChannelNightsBefore(today);
    const lastFirst = [...this.#unitIds].reverse();
    const closes = new Map<string, string[]>();
    const opens = new Map<string, string[]>();

    nights.forEach(({ date, rooms }, index) => {
      if (date < today) return;
      const closedNow = lastFirst.filter(unitId => this.#channelClosed.get(unitId)?.has(date));
      const stateOf = (unitId: string) => states.get(unitId)?.[index] ?? 'free';
      const open = lastFirst.filter(unitId => !closedNow.includes(unitId));
      // A unit booked, or blocked by the hotel or an outside calendar, is already one Port Ouvert does not sell that night.
      const unsold = open.filter(unitId => stateOf(unitId) !== 'free').length;
      const needed = Math.max(0, this.#unitIds.length - Math.max(0, rooms) - unsold);
      const chosen = [...closedNow, ...open.filter(unitId => stateOf(unitId) === 'free')].slice(0, needed);

      chosen.filter(unitId => !closedNow.includes(unitId)).forEach(unitId => add(closes, unitId, date));
      closedNow.filter(unitId => !chosen.includes(unitId)).forEach(unitId => add(opens, unitId, date));
    });

    closes.forEach((list, unitId) => {
      const kept = this.#channelClosed.get(unitId) ?? new Set<string>();
      list.forEach(night => kept.add(night));
      this.#channelClosed.set(unitId, kept);
    });
    opens.forEach((list, unitId) => list.forEach(night => this.#channelClosed.get(unitId)?.delete(night)));

    const closed = this.channelUnits(closes);
    const opened = this.channelUnits(opens);
    if (closed.length > 0) {
      this.record(UnitsClosedByChannelEvent.set({ roomTypeId: this._id.value, units: closed, at: at.toISOString() }));
    }
    if (opened.length > 0) {
      this.record(UnitsOpenedByChannelEvent.set({ roomTypeId: this._id.value, units: opened, at: at.toISOString() }));
    }
  }

  /**
   * Every night the channel manager had closed, from today on, is opened: the establishment was disconnected (ADR 151). Records
   * UnitsOpenedByChannel when any was closed; the nights before today are forgotten.
   */
  openChannelNights(at: Date): void {
    const today = dayOf(at);
    this.forgetChannelNightsBefore(today);
    const opens = new Map<string, string[]>();
    this.#channelClosed.forEach((nights, unitId) => {
      if (nights.size > 0) opens.set(unitId, [...nights]);
    });
    this.#channelClosed = new Map();

    const opened = this.channelUnits(opens);
    if (opened.length > 0) {
      this.record(UnitsOpenedByChannelEvent.set({ roomTypeId: this._id.value, units: opened, at: at.toISOString() }));
    }
  }

  /** The nights of each unit the channel manager closed, in date order: a copy. */
  get channelClosed(): Record<string, string[]> {
    return Object.fromEntries(
      [...this.#channelClosed]
        .filter(([, nights]) => nights.size > 0)
        .map(([unitId, nights]) => [unitId, [...nights].sort()]),
    );
  }

  /**
   * The channel manager priced some nights (ADR 151): each unit is priced so on each night from today, as the hotel would price it, when
   * the prices are whole amounts above 0 in the establishment's currency; anything else, or a type with no unit, records nothing.
   * Records RoomTypeRatesSet. Answers whether it was set.
   */
  setChannelRates(nights: { date: string; price: number }[], currency: string, at: Date): boolean {
    const today = dayOf(at);
    const kept = nights.filter(night => night.date >= today && Number.isInteger(night.price) && night.price > 0);
    if (currency !== this.#currency || kept.length === 0 || this.#unitIds.length === 0) return false;

    this.record(
      RoomTypeRatesSetEvent.set({
        roomTypeId: this._id.value,
        unitIds: [...this.#unitIds],
        currency: this.#currency,
        nights: kept.map(night => ({ ...night })),
        at: at.toISOString(),
      }),
    );
    return true;
  }

  /**
   * The channel manager restricted some nights (ADR 151): each unit takes the restrictions of each night from today, which Booking keeps
   * in its calendar. A type with no unit records nothing. Records RoomTypeRestrictionsSet. Answers whether they were set.
   */
  setChannelRestrictions(
    nights: {
      date: string;
      minNightsFromArrival: number | null;
      closedToArrival: boolean | null;
      closedToDeparture: boolean | null;
    }[],
    at: Date,
  ): boolean {
    const today = dayOf(at);
    const kept = nights.filter(night => night.date >= today);
    if (kept.length === 0 || this.#unitIds.length === 0) return false;

    this.record(
      RoomTypeRestrictionsSetEvent.set({
        roomTypeId: this._id.value,
        unitIds: [...this.#unitIds],
        nights: kept.map(night => ({ ...night })),
        at: at.toISOString(),
      }),
    );
    return true;
  }

  private forgetChannelNightsBefore(today: string): void {
    this.#channelClosed.forEach(nights =>
      [...nights].filter(night => night < today).forEach(night => nights.delete(night)),
    );
  }

  /** The units of the type, in its order, then any detached since, each with its nights in date order: as a fact names them. */
  private channelUnits(byUnit: Map<string, string[]>): { unitId: string; nights: string[] }[] {
    // A unit detached since keeps its nights until they are opened.
    const order = [...this.#unitIds, ...[...byUnit.keys()].filter(unitId => !this.#unitIds.includes(unitId))];
    return order
      .filter(unitId => (byUnit.get(unitId) ?? []).length > 0)
      .map(unitId => ({ unitId, nights: [...(byUnit.get(unitId) as string[])].sort() }));
  }

  toSnapshot(): RoomTypeSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      establishmentId: this.#establishmentId,
      organisationId: this.#organisationId,
      hostId: this.#hostId,
      ...this.#details,
      language: this.#language,
      nightlyPrice: this.#nightlyPrice,
      city: this.#city,
      country: this.#country,
      currency: this.#currency,
      unitIds: [...this.#unitIds],
      translations: this.translations,
      addedAt: this.#addedAt,
      channelClosed: this.channelClosed,
    };
  }
}

function add(byUnit: Map<string, string[]>, unitId: string, night: string): void {
  byUnit.set(unitId, [...(byUnit.get(unitId) ?? []), night]);
}
