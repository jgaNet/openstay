import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Currency } from '@SharedKernel/Domain/Money';

import {
  PassportDescribedEvent,
  PassportErasedEvent,
  PassportOpenedEvent,
  PassportPhotoRemovedEvent,
  PassportPhotoReportedEvent,
  PassportPhotoSetEvent,
  PassportPhotoUploadLinkClosedEvent,
  PassportPhotoUploadLinkOpenedEvent,
  PassportVisibilitySetEvent,
  TravelPreferencesSetEvent,
} from './PassportEvents';
import {
  AlreadyReported,
  InvalidPassportCity,
  InvalidPassportLanguages,
  InvalidPassportName,
  InvalidPassportPhotoUploadLink,
  InvalidReportReason,
  InvalidTravelGuests,
  NoPassportPhoto,
  OwnPassportPhoto,
  PassportPhotoUploadLinkClosed,
  PassportPhotoUploadLinkExpired,
  PassportPresentationTooLong,
  UnknownPassportElement,
  UnknownPreferredSetting,
} from './PassportExceptions';

/**
 * The elements of a passport its traveller may show to a host, each hidden until they choose to show it (ADR 145). The first name
 * and initial, the visas and the reviews by hosts are always shown, and are not among them; the travel preferences are never shown.
 */
export const PASSPORT_ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'] as const;
export type PassportElement = (typeof PASSPORT_ELEMENTS)[number];

export function isPassportElement(value: string): value is PassportElement {
  return (PASSPORT_ELEMENTS as readonly string[]).includes(value);
}

/** What a traveller usually travels with: private, read to prefill a search and a booking, deciding nothing. */
export interface TravelPreferences {
  adults: number;
  children: number;
  pet: boolean;
  /** Names of the list of listing settings (ADR 122), in the order given, each once. */
  settings: string[];
  /** The currency prices are shown in, or null for each listing's own. */
  currency: string | null;
}

/** The photo of a passport: its id, born here, when it was set, and the accounts that reported it. */
export interface PassportPhotoSnapshot {
  id: string;
  setAt: string;
  reporters: string[];
}

export interface PassportSnapshot {
  id: string;
  accountId: string;
  firstName: string;
  lastName: string;
  presentation: string;
  languages: string[];
  city: string;
  photo: PassportPhotoSnapshot | null;
  shown: PassportElement[];
  preferences: TravelPreferences | null;
  /** The upload link open for the photo, if any: its secret and when it expires. */
  photoUploadLink?: { secret: string; expiresAt: string; used?: boolean } | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/** What describing a passport takes: plain values, validated here. */
export interface PassportDescription {
  firstName: string;
  lastName: string;
  presentation: string;
  languages: string[];
  city: string;
}

export const MAX_NAME = 40;
export const MAX_PRESENTATION = 500;
export const MAX_LANGUAGES = 10;
export const MAX_LANGUAGE = 30;
export const MAX_CITY = 80;
export const MAX_REASON = 500;
export const MAX_GUESTS = 16;
/** How long an upload link takes a photo: thirty minutes, as a listing's does (ADR 130). */
export const PHOTO_UPLOAD_LINK_MINUTES = 30;

const length = (text: string) => [...text].length;

/**
 * A traveller's passport (ADR 145): how they present themself to the hosts they ask to stay with, beside the account, which is how
 * they prove themself. One per account; it is opened by the traveller's first change. Its rules are its own: what a description,
 * a photo and preferences may be, which elements a host sees, and who may report its photo, and how often. What a host sees of it
 * besides — the visas, the stamps, the reviews — is derived where it is read, never kept here.
 */
export class TravellerPassport extends AggregateRoot {
  readonly #accountId: Id;
  #description: PassportDescription;
  #photo: { id: string; setAt: Date; reporters: string[] } | null;
  #shown: Set<PassportElement>;
  #preferences: TravelPreferences | null;
  #photoUploadLink: { secret: string; expiresAt: Date; used: boolean } | null = null;

  private constructor(
    id: Id,
    accountId: Id,
    description: PassportDescription,
    photo: { id: string; setAt: Date; reporters: string[] } | null,
    shown: Set<PassportElement>,
    preferences: TravelPreferences | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#description = description;
    this.#photo = photo;
    this.#shown = shown;
    this.#preferences = preferences;
  }

  /** Opens an account's passport, empty and with every element hidden. Its identity is generated here. */
  static openFor(accountId: Id): TravellerPassport {
    const passport = new TravellerPassport(
      Id.generate(),
      accountId,
      { firstName: '', lastName: '', presentation: '', languages: [], city: '' },
      null,
      new Set(),
      null,
      0,
    );
    passport.record(PassportOpenedEvent.set({ passportId: passport._id.value, accountId: accountId.value }));
    return passport;
  }

  /** Rebuilds a passport from storage. It records nothing, and throws on corrupted data: a programming error, not a refusal. */
  static fromSnapshot(s: PassportSnapshot): TravellerPassport {
    if (!s.shown.every(isPassportElement)) throw new Error(`Passport ${s.id} shows an element it does not have`);
    const setAt = s.photo ? new Date(s.photo.setAt) : null;
    if (setAt && Number.isNaN(setAt.getTime()))
      throw new Error(`Passport ${s.id} holds a photo time that is not a time`);
    const link = s.photoUploadLink ?? null;
    const expiresAt = link ? new Date(link.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime()))
      throw new Error(`Passport ${s.id} holds an upload link time that is not a time`);
    const passport = new TravellerPassport(
      new Id(s.id),
      new Id(s.accountId),
      {
        firstName: s.firstName,
        lastName: s.lastName,
        presentation: s.presentation,
        languages: [...s.languages],
        city: s.city,
      },
      s.photo && setAt ? { id: s.photo.id, setAt, reporters: [...s.photo.reporters] } : null,
      new Set(s.shown),
      s.preferences ? { ...s.preferences, settings: [...s.preferences.settings] } : null,
      s.version,
    );
    if (link && expiresAt) passport.#photoUploadLink = { secret: link.secret, expiresAt, used: Boolean(link.used) };
    return passport;
  }

  get accountId(): Id {
    return this.#accountId;
  }

  /** The id of the photo the passport shows, or null. */
  get photoId(): string | null {
    return this.#photo?.id ?? null;
  }

  /** Whether the traveller chose to show `element` to a host. */
  shows(element: PassportElement): boolean {
    return this.#shown.has(element);
  }

  /**
   * Describes the traveller: a first name of 1 to 40 characters, a last name of at most 40 (a host reads its initial only), a
   * presentation of at most 500, at most 10 languages of 1 to 30 characters each, kept once each in the order given, and a city of
   * at most 80. Every text is kept trimmed.
   */
  describe(input: PassportDescription): IResult<undefined> {
    const firstName = String(input.firstName).trim();
    const lastName = String(input.lastName).trim();
    if (length(firstName) < 1 || length(firstName) > MAX_NAME || length(lastName) > MAX_NAME) {
      return Result.fail(new InvalidPassportName());
    }
    const presentation = String(input.presentation).trim();
    if (length(presentation) > MAX_PRESENTATION) {
      return Result.fail(new PassportPresentationTooLong(length(presentation)));
    }
    const languages: string[] = [];
    for (const raw of input.languages) {
      const language = String(raw).trim();
      if (length(language) < 1 || length(language) > MAX_LANGUAGE) return Result.fail(new InvalidPassportLanguages());
      if (!languages.some(each => each.toLowerCase() === language.toLowerCase())) languages.push(language);
    }
    if (languages.length > MAX_LANGUAGES) return Result.fail(new InvalidPassportLanguages());
    const city = String(input.city).trim();
    if (length(city) > MAX_CITY) return Result.fail(new InvalidPassportCity());

    this.#description = { firstName, lastName, presentation, languages, city };
    this.record(PassportDescribedEvent.set({ accountId: this.#accountId.value }));
    return Result.ok();
  }

  /**
   * Shows or hides elements to a host: each key an element, each value whether it is shown; the elements not named keep their
   * choice. An element the passport does not have is refused by name. It answers whether anything changed; nothing changed records
   * nothing.
   */
  setVisibility(choices: Record<string, boolean>): IResult<boolean> {
    for (const element of Object.keys(choices)) {
      if (!isPassportElement(element)) return Result.fail(new UnknownPassportElement(element));
    }
    const shown = new Set(this.#shown);
    for (const [element, show] of Object.entries(choices) as [PassportElement, boolean][]) {
      if (show) shown.add(element);
      else shown.delete(element);
    }
    const changed = shown.size !== this.#shown.size || [...shown].some(each => !this.#shown.has(each));
    if (!changed) return Result.ok(false);

    this.#shown = shown;
    this.record(
      PassportVisibilitySetEvent.set({
        accountId: this.#accountId.value,
        shown: PASSPORT_ELEMENTS.filter(each => shown.has(each)),
      }),
    );
    return Result.ok(true);
  }

  /**
   * Sets the photo, a file already normalised and kept under `photoId`, which the handler generated with it. It answers the id of
   * the photo it replaces, whose bytes are no longer kept, or null. The reports of an earlier photo do not follow the new one.
   */
  setPhoto(photoId: string, at: Date): string | null {
    const replaced = this.#photo?.id ?? null;
    this.#photo = { id: photoId, setAt: at, reporters: [] };
    this.record(PassportPhotoSetEvent.set({ accountId: this.#accountId.value, photoId }));
    return replaced;
  }

  /**
   * Opens an upload link for the photo (as a listing's, ADR 130): whoever holds its secret sets the photo from their device, without
   * signing in, for thirty minutes and once. The secret is a plain value the source of randomness proposed: at least 32 letters and
   * digits, or it is refused. A link already open is closed by it. Records `PassportPhotoUploadLinkOpened`, never the secret.
   */
  openPhotoUploadLink(secret: string, at: Date): IResult<{ secret: string; expiresAt: Date }> {
    if (!/^[A-Za-z0-9]{32,}$/.test(secret)) return Result.fail(new InvalidPassportPhotoUploadLink());
    if (this.#photoUploadLink && !this.#photoUploadLink.used)
      this.record(PassportPhotoUploadLinkClosedEvent.set({ accountId: this.#accountId.value }));
    const expiresAt = new Date(at.getTime() + PHOTO_UPLOAD_LINK_MINUTES * 60_000);
    this.#photoUploadLink = { secret, expiresAt, used: false };
    this.record(
      PassportPhotoUploadLinkOpenedEvent.set({ accountId: this.#accountId.value, expiresAt: expiresAt.toISOString() }),
    );
    return Result.ok({ secret, expiresAt });
  }

  /**
   * Whether the link of `secret` still takes a photo at `at`: one closed, used or replaced is `PassportPhotoUploadLinkClosed`; one
   * past its thirty minutes, `PassportPhotoUploadLinkExpired`.
   */
  photoUploadLinkOpen(secret: string, at: Date): IResult<{ expiresAt: Date }> {
    const link = this.#photoUploadLink;
    if (!link || link.secret !== secret || link.used) return Result.fail(new PassportPhotoUploadLinkClosed());
    if (at.getTime() >= link.expiresAt.getTime())
      return Result.fail(new PassportPhotoUploadLinkExpired(link.expiresAt.toISOString()));
    return Result.ok({ expiresAt: link.expiresAt });
  }

  /**
   * Sets the photo through the upload link of `secret`, a file already normalised and kept under `photoId`: the link must still be
   * open, and it is closed by the photo it took, so a link sets one photo. Answers the id of the photo replaced, or null.
   */
  setPhotoByLink(secret: string, photoId: string, at: Date): IResult<string | null> {
    const open = this.photoUploadLinkOpen(secret, at);
    if (open.isFailure()) return open;
    // Kept, marked used: the link's page then says it was used, not that it never was.
    this.#photoUploadLink = { ...this.#photoUploadLink!, used: true };
    this.record(PassportPhotoUploadLinkClosedEvent.set({ accountId: this.#accountId.value }));
    return Result.ok(this.setPhoto(photoId, at));
  }

  /** The traveller removes their photo; a passport with none is refused. It answers the id of the photo removed. */
  removePhoto(): IResult<string> {
    if (!this.#photo) return Result.fail(new NoPassportPhoto());
    const photoId = this.#photo.id;
    this.#photo = null;
    this.record(PassportPhotoRemovedEvent.set({ accountId: this.#accountId.value, photoId, by: 'traveller' }));
    return Result.ok(photoId);
  }

  /**
   * Removes the photo an upheld report was about, and nothing else (ADR 145). A photo already replaced or removed is left as it is,
   * so a decision told twice removes it once: it answers whether it removed it.
   */
  removeUpheldPhoto(photoId: string): boolean {
    if (this.#photo?.id !== photoId) return false;
    this.#photo = null;
    this.record(PassportPhotoRemovedEvent.set({ accountId: this.#accountId.value, photoId, by: 'moderation' }));
    return true;
  }

  /**
   * An account reports the photo, saying why in 1 to 500 characters. Its traveller cannot (they remove it), and an account reports
   * a photo once. The report's id is born here; Moderation keeps it. Whether the account may see the photo at all is the handler's
   * to ask first.
   */
  reportPhoto({ reporterId, reason, at }: { reporterId: string; reason: string; at: Date }): IResult<string> {
    if (!this.#photo) return Result.fail(new NoPassportPhoto());
    if (reporterId === this.#accountId.value) return Result.fail(new OwnPassportPhoto());
    const why = String(reason).trim();
    if (length(why) < 1 || length(why) > MAX_REASON) return Result.fail(new InvalidReportReason());
    if (this.#photo.reporters.includes(reporterId)) return Result.fail(new AlreadyReported());

    this.#photo.reporters.push(reporterId);
    const reportId = Id.generate().value;
    this.record(
      PassportPhotoReportedEvent.set({
        reportId,
        accountId: this.#accountId.value,
        photoId: this.#photo.id,
        reporterId,
        reason: why,
        reportedAt: at.toISOString(),
      }),
    );
    return Result.ok(reportId);
  }

  /**
   * Sets the travel preferences: 1 to 16 adults and 0 to 16 children, whole numbers; whether a pet travels; settings named in the
   * list `known` gives, each once in the order given; and a currency Akoste prices in, or none.
   */
  setPreferences(input: TravelPreferences, known: string[]): IResult<undefined> {
    const whole = (n: unknown, min: number) =>
      Number.isInteger(n) && (n as number) >= min && (n as number) <= MAX_GUESTS;
    if (!whole(input.adults, 1) || !whole(input.children, 0)) return Result.fail(new InvalidTravelGuests());
    const settings: string[] = [];
    for (const setting of input.settings) {
      if (!known.includes(setting)) return Result.fail(new UnknownPreferredSetting(setting));
      if (!settings.includes(setting)) settings.push(setting);
    }
    let currency: string | null = null;
    if (input.currency !== null) {
      const parsed = Currency.create(input.currency);
      if (parsed.isFailure()) return parsed;
      currency = parsed.data.code;
    }

    this.#preferences = { adults: input.adults, children: input.children, pet: Boolean(input.pet), settings, currency };
    this.record(TravelPreferencesSetEvent.set({ accountId: this.#accountId.value }));
    return Result.ok();
  }

  /**
   * Erases the passport with the account that closed (ADR 52): every text, the photo, the choices and the preferences. It answers
   * the id of the photo whose bytes go with it, or null.
   */
  erase(): string | null {
    const photoId = this.#photo?.id ?? null;
    this.#description = { firstName: '', lastName: '', presentation: '', languages: [], city: '' };
    this.#photo = null;
    this.#shown = new Set();
    this.#preferences = null;
    this.#photoUploadLink = null;
    this.record(PassportErasedEvent.set({ accountId: this.#accountId.value }));
    return photoId;
  }

  toSnapshot(): PassportSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      ...this.#description,
      languages: [...this.#description.languages],
      photo: this.#photo
        ? { id: this.#photo.id, setAt: this.#photo.setAt.toISOString(), reporters: [...this.#photo.reporters] }
        : null,
      shown: PASSPORT_ELEMENTS.filter(each => this.#shown.has(each)),
      preferences: this.#preferences ? { ...this.#preferences, settings: [...this.#preferences.settings] } : null,
      photoUploadLink: this.#photoUploadLink
        ? {
            secret: this.#photoUploadLink.secret,
            expiresAt: this.#photoUploadLink.expiresAt.toISOString(),
            used: this.#photoUploadLink.used,
          }
        : null,
      version: this.version,
    };
  }
}
