import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { EstablishmentActor, mayChange } from '@Contexts/Hotels/Domain/Actor';
import { NotAnEstablishmentManager } from '@Contexts/Hotels/Domain/HotelsExceptions';
import { EstablishmentTranslation, withTranslation } from '@Contexts/Hotels/Domain/Translations';

import { ESTABLISHMENT_STATUSES, EstablishmentSnapshot, EstablishmentStatus, ReceptionHours } from './DTOs';
import {
  EstablishmentDescribedEvent,
  EstablishmentLocatedEvent,
  EstablishmentOpenedEvent,
  EstablishmentPublishedEvent,
  EstablishmentTranslatedEvent,
} from './EstablishmentEvents';
import { InvalidEstablishmentCountry, TraderInformationRequired } from './EstablishmentExceptions';
import { EstablishmentLocation, EstablishmentPoint } from './EstablishmentLocation';
import { EstablishmentDetails, EstablishmentPlace } from './EstablishmentRules';

/**
 * What Accounts says of the organisation an establishment is opened for, read when the command runs: its owner, the account every
 * unit listing is hosted by (ADR 80: an organisation's listing is its owner's), and whether that owner declared its trader information.
 */
export interface OrganisationStanding {
  id: string;
  ownerId: string;
  traderDeclared: boolean;
}

/**
 * An establishment — a hotel, a guest house — of an organisation (ADR 109): what it says of itself, where it is and what it is priced
 * in, and whether it is published. Only an organisation whose owner declared its trader information opens one (ADR 80); its owner and
 * managers open it, describe it, place it on the map and publish it, its viewers read it. Its city, country and currency are said once,
 * when it is opened: every unit of its room types is a listing there, in that currency. It has no place on the map until it is placed,
 * and every unit of it is placed where it is (the establishment-location storm). Its id is born here.
 */
export class Establishment extends AggregateRoot {
  readonly #organisationId: string;
  readonly #hostId: string;
  readonly #place: EstablishmentPlace;
  readonly #openedAt: string;
  #details: EstablishmentDetails;
  #status: EstablishmentStatus;
  #publishedAt: string | null;
  #location: EstablishmentLocation | null;
  #language: string | null;
  #translations: EstablishmentTranslation[];

  private constructor(
    id: Id,
    version: number,
    s: Omit<EstablishmentSnapshot, 'id' | 'version' | 'location'>,
    location: EstablishmentLocation | null,
  ) {
    super(id, version);
    this.#organisationId = s.organisationId;
    this.#hostId = s.hostId;
    this.#place = { city: s.city, country: s.country, currency: s.currency };
    this.#openedAt = s.openedAt;
    this.#details = {
      name: s.name,
      description: s.description,
      address: s.address,
      receptionHours: s.receptionHours,
    };
    this.#status = s.status;
    this.#publishedAt = s.publishedAt;
    this.#location = location;
    this.#language = s.language ?? null;
    this.#translations = (s.translations ?? []).map(each => ({ ...each }));
  }

  /**
   * Opens an establishment for the organisation, a draft: the actor is its owner or one of its managers, and its owner declared its
   * trader information. The details and the place were checked by their rules; the country is one of `countries`, those a listing may
   * be in as Listings says it when the command runs, so that every unit of its room types can be drafted there (the
   * room-type-description storm).
   */
  static open(input: {
    organisation: OrganisationStanding;
    by: EstablishmentActor;
    details: EstablishmentDetails;
    place: EstablishmentPlace;
    countries: readonly string[];
    /** The language its description is written in, checked (`checkEstablishmentLanguage`); left out, none. */
    language?: string | null;
    at: Date;
  }): IResult<Establishment> {
    if (!mayChange(input.by)) return Result.fail(new NotAnEstablishmentManager());
    if (!input.organisation.traderDeclared) return Result.fail(new TraderInformationRequired(input.organisation.id));
    if (!input.countries.includes(input.place.country)) {
      return Result.fail(new InvalidEstablishmentCountry(input.place.country));
    }

    const at = input.at.toISOString();
    const establishment = new Establishment(
      Id.generate(),
      0,
      {
        organisationId: input.organisation.id,
        hostId: input.organisation.ownerId,
        ...input.details,
        ...input.place,
        status: 'draft',
        openedAt: at,
        publishedAt: null,
        language: input.language ?? null,
        translations: [],
      },
      null,
    );
    establishment.record(
      EstablishmentOpenedEvent.set({
        establishmentId: establishment._id.value,
        organisationId: input.organisation.id,
        openedBy: input.by.id.value,
        at,
      }),
    );
    return Result.ok(establishment);
  }

  /** Rebuilds an establishment from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: EstablishmentSnapshot): Establishment {
    const { id, version, location, ...rest } = snapshot;
    if (!ESTABLISHMENT_STATUSES.includes(rest.status) || !rest.organisationId || !rest.hostId) {
      throw new Error(`Corrupted establishment ${id}`);
    }
    let placed: EstablishmentLocation | null = null;
    if (location) {
      const checked = EstablishmentLocation.create(location);
      if (checked.isFailure()) throw new Error(`Corrupted establishment ${id}: ${checked.error.message}`);
      placed = checked.data;
    }
    return new Establishment(new Id(id), version, rest, placed);
  }

  get organisationId(): string {
    return this.#organisationId;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get name(): string {
    return this.#details.name;
  }

  get place(): EstablishmentPlace {
    return { ...this.#place };
  }

  get status(): EstablishmentStatus {
    return this.#status;
  }

  get receptionHours(): ReceptionHours | null {
    return this.#details.receptionHours;
  }

  /** Where the establishment is on the map, or null until it is placed. */
  get location(): EstablishmentPoint | null {
    return this.#location ? { ...this.#location.value } : null;
  }

  /** Its owner or a manager says again what the establishment says of itself, replacing what it said; its place stays. */
  describe(by: EstablishmentActor, details: EstablishmentDetails, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());

    this.#details = details;
    this.record(
      EstablishmentDescribedEvent.set({ establishmentId: this._id.value, by: by.id.value, at: at.toISOString() }),
    );
    return Result.ok(this._id.value);
  }

  /** The language its description is written in; null when none was given. */
  get language(): string | null {
    return this.#language;
  }

  /** Its description in the languages other than its own, in the order they were first written: a copy. */
  get translations(): EstablishmentTranslation[] {
    return this.#translations.map(each => ({ ...each }));
  }

  /**
   * Its owner or a manager writes the establishment's description in a language (the hotel-translations storm). In its own language it
   * is its own description; in another, that language's text is replaced, or written if it had none. The same text records nothing.
   */
  translate(by: EstablishmentActor, translation: EstablishmentTranslation, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());

    const { language, description } = translation;
    const ownText = description === this.#details.description;
    if (this.#language === null && ownText) {
      // An establishment opened before it had a language: its own text written in a language says which language it is in.
      this.#language = language;
      this.#translations = this.#translations.filter(each => each.language !== language);
    } else if (language === this.#language) {
      if (ownText) return Result.ok(this._id.value);
      this.#details = { ...this.#details, description };
    } else {
      const had = this.#translations.find(each => each.language === language);
      if (had && had.description === description) return Result.ok(this._id.value);
      this.#translations = withTranslation(this.#translations, { language, description });
    }
    this.record(
      EstablishmentTranslatedEvent.set({
        establishmentId: this._id.value,
        language,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its owner or a manager places the establishment on the map, or moves it, at any time: every unit of its room types (`unitIds`, as
   * the command read them) is placed at the same point. Placing it again at the point it has changes nothing and records nothing.
   */
  locate(by: EstablishmentActor, location: EstablishmentLocation, unitIds: string[], at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#location?.equals(location)) return Result.ok(this._id.value);

    this.#location = location;
    this.record(
      EstablishmentLocatedEvent.set({
        establishmentId: this._id.value,
        unitIds: [...unitIds],
        latitude: location.value.latitude,
        longitude: location.value.longitude,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /** Its owner or a manager publishes the establishment. Publishing a published one changes nothing and records nothing. */
  publish(by: EstablishmentActor, at: Date): IResult<string> {
    if (!mayChange(by)) return Result.fail(new NotAnEstablishmentManager());
    if (this.#status === 'published') return Result.ok(this._id.value);

    this.#status = 'published';
    this.#publishedAt = at.toISOString();
    this.record(
      EstablishmentPublishedEvent.set({ establishmentId: this._id.value, by: by.id.value, at: this.#publishedAt }),
    );
    return Result.ok(this._id.value);
  }

  toSnapshot(): EstablishmentSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      organisationId: this.#organisationId,
      hostId: this.#hostId,
      ...this.#details,
      ...this.#place,
      status: this.#status,
      openedAt: this.#openedAt,
      publishedAt: this.#publishedAt,
      location: this.location,
      language: this.#language,
      translations: this.translations,
    };
  }
}
