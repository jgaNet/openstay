import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { TermsStanding, acceptedTerms } from './AcceptedTerms';
import {
  EXPERIENCE_STATUSES,
  BestTime,
  ExperienceAccess,
  ExperienceDescription,
  ExperiencePlace,
  ExperiencePrice,
  ExperienceSnapshot,
  ExperienceStatus,
  ExperienceTranslation,
  OpeningHours,
} from './DTOs';
import {
  ExperienceAccessSetEvent,
  ExperienceArchivedEvent,
  ExperienceModerationSuspensionLiftedEvent,
  ExperienceReinstatedEvent,
  ExperienceSuspendedEvent,
  ExperienceDescribedEvent,
  ExperienceDraftedEvent,
  ExperienceLocatedEvent,
  ExperiencePricedEvent,
  ExperiencePublishedEvent,
  ExperienceTranslatedEvent,
  ExperienceUnpublishedEvent,
  BestTimesSetEvent,
  ExperiencePhotoAddedEvent,
  ExperiencePhotoRemovedEvent,
  ExperiencePhotosReorderedEvent,
  OpeningHoursSetEvent,
} from './ExperienceEvents';
import { publishBlockers } from './ExperienceChecklist';
import {
  ExperienceCannotBePublished,
  ExperienceDescriptionMissing,
  ExperienceIsArchived,
  ExperienceIsSuspendedByModeration,
  ExperienceNotPublished,
  ExperienceNotSuspendedByModeration,
  NotAnExperienceOrganiser,
  TranslationInDefaultLanguage,
} from './ExperienceExceptions';
import { ExperiencePhoto, ExperiencePhotoOrigin, MAX_EXPERIENCE_PHOTOS } from './ExperiencePhoto';
import { InvalidPhotoOrder, PhotoNotFound, TooManyPhotos } from './ExperiencePhotoExceptions';
import { ExperiencePhotoFile } from './ExperiencePhotoFile';
import { checkAccess, checkDescription, checkPlace, checkPrice, checkTranslation } from './ExperienceRules';
import { checkBestTimes, checkOpeningHours } from './OpeningHoursRules';
import { ExperienceActor, ExperienceOrganiser, mayChange } from './Organiser';
import { ReinstatementNote } from './ReinstatementNote';

/**
 * An experience — an activity, an event, a place to see — of the catalogue (ADR 167, ADR 168, the experience-catalog storm): drafted by
 * an account for itself or for an organisation it owns or manages, described in a language, placed on the map with the time zone of its
 * place, given an access mode, and published once its checklist is complete and its publisher accepted the terms in force. Its id is
 * born here. A permanent one says when it is open (its opening hours and the dates it is closed) and when it is best visited; an event's
 * dated occurrences are aggregates of their own (ExperienceOccurrence). Its photos are a listing's: twenty at most, in its organiser's
 * order, the first the cover, their bytes in the object store. Its title and description are translated into other languages, read in
 * the reader's when there is one; it has an indicative price, free or per person, which publishing requires. Its organiser unpublishes
 * it and publishes it again, or archives it for good: an archived experience refuses every change, its occurrences' included.
 * Moderation suspends it when a report of it is upheld, apart from its organiser's own status: while it is suspended it is shown to
 * nobody but its organiser side and the administrators, and its organiser does not publish it, until an administrator reinstates it.
 */
export class Experience extends AggregateRoot {
  readonly #organiser: ExperienceOrganiser;
  readonly #draftedAt: string;
  #status: ExperienceStatus;
  #description: ExperienceDescription | null;
  #place: ExperiencePlace | null;
  #access: ExperienceAccess | null;
  #openingHours: OpeningHours | null;
  #bestTimes: BestTime[];
  #photos: ExperiencePhoto[];
  #translations: ExperienceTranslation[];
  #price: ExperiencePrice | null;
  #publishedAt: string | null;
  #unpublishedAt: string | null;
  #archivedAt: string | null;
  #suspendedAt: string | null;

  private constructor(id: Id, version: number, s: Omit<ExperienceSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#organiser = { accountId: s.accountId, organisationId: s.organisationId };
    this.#draftedAt = s.draftedAt;
    this.#status = s.status;
    this.#description = s.description ? { ...s.description, categories: [...s.description.categories] } : null;
    this.#place = s.place ? { ...s.place } : null;
    this.#access = s.access ? { ...s.access } : null;
    this.#openingHours = s.openingHours ? copyHours(s.openingHours) : null;
    this.#bestTimes = copyTimes(s.bestTimes);
    this.#photos = s.photos.map(photo => ({ ...photo }));
    this.#translations = s.translations.map(each => ({ ...each }));
    this.#price = s.price ? { ...s.price } : null;
    this.#publishedAt = s.publishedAt;
    this.#unpublishedAt = s.unpublishedAt;
    this.#archivedAt = s.archivedAt;
    this.#suspendedAt = s.suspendedAt;
  }

  /**
   * An account drafts an experience: for itself, or for an organisation (`organisationId`) it owns or manages, which `by` says, as
   * Accounts answered it when the command ran. A viewer of the organisation, or an account that is none of it, drafts nothing for it.
   */
  static draft(input: { by: ExperienceActor; organisationId: string | null; at: Date }): IResult<Experience> {
    const organiser = { accountId: input.by.id.value, organisationId: input.organisationId };
    if (!mayChange(organiser, input.by)) return Result.fail(new NotAnExperienceOrganiser());

    const at = input.at.toISOString();
    const experience = new Experience(Id.generate(), 0, {
      ...organiser,
      status: 'draft',
      description: null,
      place: null,
      access: null,
      openingHours: null,
      bestTimes: [],
      photos: [],
      translations: [],
      price: null,
      draftedAt: at,
      publishedAt: null,
      unpublishedAt: null,
      archivedAt: null,
      suspendedAt: null,
    });
    experience.record(
      ExperienceDraftedEvent.set({
        experienceId: experience._id.value,
        accountId: organiser.accountId,
        organisationId: organiser.organisationId,
        at,
      }),
    );
    return Result.ok(experience);
  }

  /** Rebuilds an experience from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ExperienceSnapshot): Experience {
    const { id, version, ...rest } = snapshot;
    const corrupted = (why: string) => new Error(`Corrupted experience ${id}: ${why}`);
    if (!id || !rest.accountId || !EXPERIENCE_STATUSES.includes(rest.status) || !rest.draftedAt) {
      throw corrupted('identity, organiser or status');
    }
    if (rest.description && checkDescription(rest.description).isFailure()) throw corrupted('description');
    if (rest.place && checkPlace(rest.place).isFailure()) throw corrupted('place');
    if (rest.access && checkAccess(rest.access).isFailure()) throw corrupted('access');
    if (rest.openingHours && checkOpeningHours(rest.openingHours).isFailure()) throw corrupted('opening hours');
    if (!Array.isArray(rest.bestTimes) || checkBestTimes(rest.bestTimes).isFailure()) throw corrupted('best times');
    if (!Array.isArray(rest.photos) || !photosSound(rest.photos)) throw corrupted('photos');
    if (!Array.isArray(rest.translations) || !translationsSound(rest.translations, rest.description?.defaultLanguage)) {
      throw corrupted('translations');
    }
    if (rest.price && checkPrice(rest.price).isFailure()) throw corrupted('price');
    // Published before a price was required, an experience stays published without one: the price is checked when it is published.
    if (rest.status === 'published' && (!rest.description || !rest.place || !rest.access || !rest.publishedAt)) {
      throw corrupted('published without its checklist');
    }
    if (rest.status === 'archived' && !rest.archivedAt) throw corrupted('archived without its time');
    if (
      rest.suspendedAt !== null &&
      (typeof rest.suspendedAt !== 'string' || Number.isNaN(Date.parse(rest.suspendedAt)))
    ) {
      throw corrupted('suspension');
    }
    return new Experience(new Id(id), version, rest);
  }

  get organiser(): ExperienceOrganiser {
    return { ...this.#organiser };
  }

  get status(): ExperienceStatus {
    return this.#status;
  }

  /** Whether moderation suspended it, apart from its status, until an administrator reinstates it. */
  get suspended(): boolean {
    return this.#suspendedAt !== null;
  }

  /** The time zone of its place, its occurrences' times are read in; null until it is placed. */
  get timeZone(): string | null {
    return this.#place?.timeZone ?? null;
  }

  /** The photos of the experience, in its organiser's order, the first the cover: copies, never the experience's own list. */
  get photos(): ExperiencePhoto[] {
    return this.#photos.map(photo => ({ ...photo }));
  }

  /**
   * Its organiser says what the experience says of itself, replacing what it said. A translation in the language it is now described
   * in is dropped: that text is the experience's own.
   */
  describe(by: ExperienceActor, description: ExperienceDescription, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#description = { ...description, categories: [...description.categories] };
    this.#translations = this.#translations.filter(each => each.language !== description.defaultLanguage);
    this.record(ExperienceDescribedEvent.set({ experienceId: this._id.value, by: by.id.value, at: at.toISOString() }));
    return Result.ok(this._id.value);
  }

  /** Its organiser places the experience on the map, or moves it, with its address and the time zone of its place. */
  locate(by: ExperienceActor, place: ExperiencePlace, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#place = { ...place };
    this.record(
      ExperienceLocatedEvent.set({
        experienceId: this._id.value,
        latitude: place.latitude,
        longitude: place.longitude,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /** Its organiser says how a person attends the experience: free, or booked at the organiser's own address. */
  setAccess(by: ExperienceActor, access: ExperienceAccess, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#access = { ...access };
    this.record(
      ExperienceAccessSetEvent.set({
        experienceId: this._id.value,
        mode: access.mode,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser says when the experience is open — its weekly opening hours and the dates it is closed, each checked by its rule —
   * replacing what it said; null clears them. Whatever its status.
   */
  setOpeningHours(by: ExperienceActor, hours: OpeningHours | null, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#openingHours = hours ? copyHours(hours) : null;
    this.record(
      OpeningHoursSetEvent.set({
        experienceId: this._id.value,
        open: hours !== null,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser says when the experience is best visited, and the crowd they expect then, replacing what they said; none clears it.
   * Purely shown: it never hides the experience from a search.
   */
  setBestTimes(by: ExperienceActor, times: BestTime[], at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#bestTimes = copyTimes(times);
    this.record(
      BestTimesSetEvent.set({
        experienceId: this._id.value,
        count: times.length,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser translates the experience's title and description into a language other than its default one, each checked as
   * describing checks them; a translation in that language is replaced. The experience is described first, in its default language
   * (`ExperienceDescriptionMissing`), and its default language is not translated into (`TranslationInDefaultLanguage`): describing
   * changes that text. Whatever its status until it is archived.
   */
  translate(by: ExperienceActor, translation: ExperienceTranslation, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    if (!this.#description) return Result.fail(new ExperienceDescriptionMissing('translating it'));
    if (translation.language === this.#description.defaultLanguage) {
      return Result.fail(new TranslationInDefaultLanguage(translation.language));
    }

    this.#translations = [
      ...this.#translations.filter(each => each.language !== translation.language),
      { ...translation },
    ].sort((a, b) => (a.language < b.language ? -1 : a.language > b.language ? 1 : 0));
    this.record(
      ExperienceTranslatedEvent.set({
        experienceId: this._id.value,
        language: translation.language,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser gives the experience its indicative price — free, or per adult and optionally per child in a currency — replacing
   * the one it had. Shown as indicative; nothing is paid on Akoste.
   */
  price(by: ExperienceActor, price: ExperiencePrice, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#price = { ...price };
    this.record(
      ExperiencePricedEvent.set({
        experienceId: this._id.value,
        free: price.free,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser publishes a draft, or publishes again an unpublished experience, once its checklist is complete — described,
   * placed, its access mode set, priced — each missing step refused by its own name, in that order (ExperienceChecklist) — and once
   * the publisher accepted the terms in force (`terms`, as Accounts says it when the command runs; request 98). An experience already
   * published is not published again; an archived one never is.
   */
  publish(by: ExperienceActor, terms: TermsStanding, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    if (this.#status === 'published') return Result.fail(new ExperienceCannotBePublished(this.#status));
    if (this.#suspendedAt !== null) return Result.fail(new ExperienceIsSuspendedByModeration());
    const [blocker] = publishBlockers({
      description: this.#description !== null,
      location: this.#place !== null,
      access: this.#access !== null,
      price: this.#price !== null,
    });
    if (blocker) return Result.fail(blocker);
    const accepted = acceptedTerms(terms);
    if (accepted.isFailure()) return Result.fail(accepted.error);

    this.#status = 'published';
    this.#publishedAt = at.toISOString();
    this.record(ExperiencePublishedEvent.set({ experienceId: this._id.value, by: by.id.value, at: this.#publishedAt }));
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser unpublishes a published experience: it is back with its organiser side, no longer found nor read by anyone else,
   * until it is published again. Any other status is refused (`ExperienceNotPublished`).
   */
  unpublish(by: ExperienceActor, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    if (this.#status !== 'published') return Result.fail(new ExperienceNotPublished(this.#status));

    this.#status = 'unpublished';
    this.#unpublishedAt = at.toISOString();
    this.record(
      ExperienceUnpublishedEvent.set({ experienceId: this._id.value, by: by.id.value, at: this.#unpublishedAt }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Its organiser archives the experience, whatever its status but archived: for good, it is no longer found nor read by anyone but
   * its organiser side, and nothing of it changes any more. Its occurrences are not cancelled.
   */
  archive(by: ExperienceActor, at: Date): IResult<string> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);

    this.#status = 'archived';
    this.#archivedAt = at.toISOString();
    this.record(ExperienceArchivedEvent.set({ experienceId: this._id.value, by: by.id.value, at: this.#archivedAt }));
    return Result.ok(this._id.value);
  }

  /**
   * Moderation suspends the experience, an administrator having upheld a report of it (`reportId`), at `at`: apart from its
   * organiser's status, which it keeps, it is shown to nobody but its organiser side and the administrators from then on. One already
   * suspended, or archived, is left as it is. Says whether the experience changed, so that a reaction saves only what it changed and a
   * fact delivered twice changes nothing the second time.
   */
  suspendByModeration(reportId: string, at: Date): boolean {
    if (this.#status === 'archived') return false;
    if (this.#suspendedAt !== null) return false;

    this.#suspendedAt = at.toISOString();
    this.record(ExperienceSuspendedEvent.set({ experienceId: this._id.value, reportId, at: this.#suspendedAt }));
    return true;
  }

  /**
   * Moderation reversed on appeal the upheld decision that suspended the experience (ADR 154), at `at`: it is shown again as its status
   * says, as a reinstatement makes it. One not suspended, or archived since, is left as it is. Says whether the experience changed, so
   * that a reaction saves only what it changed and a fact delivered twice changes nothing the second time.
   */
  liftModerationSuspension(at: Date): boolean {
    if (this.#status === 'archived') return false;
    if (this.#suspendedAt === null) return false;

    this.#suspendedAt = null;
    this.record(ExperienceModerationSuspensionLiftedEvent.set({ experienceId: this._id.value, at: at.toISOString() }));
    return true;
  }

  /**
   * An administrator (`by`, as Accounts said it when the command ran) reinstates an experience moderation suspended, with a note
   * saying why: it is shown again as its status says. One that is not suspended is refused (`ExperienceNotSuspendedByModeration`), and
   * an archived one too (`ExperienceIsArchived`). The note, the administrator and the time of the decision are recorded with the fact.
   */
  reinstate(note: ReinstatementNote, by: Id, at: Date): IResult<string> {
    if (this.#status === 'archived') return Result.fail(new ExperienceIsArchived());
    if (this.#suspendedAt === null) return Result.fail(new ExperienceNotSuspendedByModeration());

    this.#suspendedAt = null;
    this.record(
      ExperienceReinstatedEvent.set({
        experienceId: this._id.value,
        note: note.value,
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok(this._id.value);
  }

  /**
   * Whether `by` may change the experience's occurrences now — schedule them or cancel one: its organiser side
   * (`NotAnExperienceOrganiser`), while it is not archived (`ExperienceIsArchived`).
   */
  occurrencesChangeableBy(by: ExperienceActor): IResult<undefined> {
    return this.#changeableBy(by);
  }

  /**
   * Whether `by` may add photos to the experience now, and how many more it takes: its organiser side only
   * (`NotAnExperienceOrganiser`), until it is archived (`ExperienceIsArchived`). Asked before a single byte is fetched or kept, so that a caller the experience refuses has nothing
   * fetched or stored; the experience decides again on each photo it is given.
   */
  photoRoomFor(by: ExperienceActor): IResult<number> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    return Result.ok(Math.max(0, MAX_EXPERIENCE_PHOTOS - this.#photos.length));
  }

  /**
   * The experience's photo that a file already is: the one added from the same source, or the one whose bytes have the same hash;
   * `null` when there is none. A photo removed is no longer one, so the file may come again.
   */
  photoAlreadyImported(match: { source?: string; sha256?: string }): ExperiencePhoto | null {
    const found = this.#photos.find(
      photo =>
        (match.source !== undefined && photo.source === match.source) ||
        (match.sha256 !== undefined && photo.sha256 === match.sha256),
    );
    return found ? { ...found } : null;
  }

  /**
   * Its organiser adds a photo, whatever its status: the file was checked (a JPEG, a PNG or a WebP read from its bytes, 1 byte to
   * 10 MB, a name of 1 to 200 characters) and its bytes are in the object store under `object.key`, served at `object.url`, which the
   * experience keeps. Twenty photos at most (`TooManyPhotos`); the new one is the last. An import gives the photo's origin, which the
   * experience keeps with it. Records `ExperiencePhotoAdded`, and answers the photo as it is kept.
   */
  addPhoto(
    by: ExperienceActor,
    file: ExperiencePhotoFile,
    object: { key: string; url: string },
    at: Date,
    origin?: ExperiencePhotoOrigin,
  ): IResult<ExperiencePhoto> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    if (this.#photos.length >= MAX_EXPERIENCE_PHOTOS) return Result.fail(new TooManyPhotos(MAX_EXPERIENCE_PHOTOS));

    const photo: ExperiencePhoto = {
      id: Id.generate().value,
      key: object.key,
      url: object.url,
      type: file.type,
      size: file.size,
      addedAt: at.toISOString(),
      ...(origin && { source: origin.source, sha256: origin.sha256 }),
    };
    this.#photos = [...this.#photos, photo];
    this.record(
      ExperiencePhotoAddedEvent.set({
        experienceId: this._id.value,
        photoId: photo.id,
        key: photo.key,
        by: by.id.value,
        at: photo.addedAt,
      }),
    );
    return Result.ok({ ...photo });
  }

  /**
   * Its organiser puts the photos in a new order, the first the cover. The order names each photo of the experience once and no other
   * (`InvalidPhotoOrder`). Records `ExperiencePhotosReordered`.
   */
  reorderPhotos(by: ExperienceActor, photoIds: unknown, at: Date): IResult<undefined> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    if (!Array.isArray(photoIds) || photoIds.some(each => typeof each !== 'string')) {
      return Result.fail(new InvalidPhotoOrder(photoIds));
    }
    const ids = photoIds as string[];
    const sameSet =
      ids.length === this.#photos.length &&
      new Set(ids).size === ids.length &&
      ids.every(id => this.#photos.some(photo => photo.id === id));
    if (!sameSet) return Result.fail(new InvalidPhotoOrder(photoIds));

    this.#photos = ids.map(id => this.#photos.find(photo => photo.id === id)!);
    this.record(
      ExperiencePhotosReorderedEvent.set({
        experienceId: this._id.value,
        photoIds: [...ids],
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * Its organiser removes a photo. A photo the experience does not have is `PhotoNotFound`. Records `ExperiencePhotoRemoved` with the
   * object's key, so that the reaction removes the object once the fact is durable.
   */
  removePhoto(by: ExperienceActor, photoId: string, at: Date): IResult<undefined> {
    const changeable = this.#changeableBy(by);
    if (changeable.isFailure()) return Result.fail(changeable.error);
    const photo = this.#photos.find(each => each.id === photoId);
    if (!photo) return Result.fail(new PhotoNotFound(photoId));

    this.#photos = this.#photos.filter(each => each !== photo);
    this.record(
      ExperiencePhotoRemovedEvent.set({
        experienceId: this._id.value,
        photoId: photo.id,
        key: photo.key,
        by: by.id.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Whether `by` changes the experience now: its organiser side (`NotAnExperienceOrganiser`), until it is archived (ExperienceIsArchived). */
  #changeableBy(by: ExperienceActor): IResult<undefined> {
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());
    if (this.#status === 'archived') return Result.fail(new ExperienceIsArchived());
    return Result.ok();
  }

  toSnapshot(): ExperienceSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      accountId: this.#organiser.accountId,
      organisationId: this.#organiser.organisationId,
      status: this.#status,
      description: this.#description ? { ...this.#description, categories: [...this.#description.categories] } : null,
      place: this.#place ? { ...this.#place } : null,
      access: this.#access ? { ...this.#access } : null,
      openingHours: this.#openingHours ? copyHours(this.#openingHours) : null,
      bestTimes: copyTimes(this.#bestTimes),
      photos: this.#photos.map(photo => ({ ...photo })),
      translations: this.#translations.map(each => ({ ...each })),
      price: this.#price ? { ...this.#price } : null,
      draftedAt: this.#draftedAt,
      publishedAt: this.#publishedAt,
      unpublishedAt: this.#unpublishedAt,
      archivedAt: this.#archivedAt,
      suspendedAt: this.#suspendedAt,
    };
  }
}

function copyHours(hours: OpeningHours): OpeningHours {
  return {
    week: Object.fromEntries(
      Object.entries(hours.week).map(([day, ranges]) => [day, ranges.map(range => ({ ...range }))]),
    ) as OpeningHours['week'],
    closedDates: [...hours.closedDates],
  };
}

function copyTimes(times: BestTime[]): BestTime[] {
  return times.map(time => ({ ...time, months: time.months ? [...time.months] : null }));
}

/** Whether stored photos are photos: an id, a key, an address, a type a photo may have and a time each, twenty at most, each once. */
function photosSound(photos: ExperiencePhoto[]): boolean {
  return (
    photos.length <= MAX_EXPERIENCE_PHOTOS &&
    new Set(photos.map(photo => photo.id)).size === photos.length &&
    photos.every(
      photo =>
        Boolean(photo.id && photo.key && photo.url) &&
        ExperiencePhotoFile.isType(photo.type) &&
        !Number.isNaN(Date.parse(photo.addedAt)),
    )
  );
}

/** Whether stored translations are translations: each checked, each in its own language, none in the default one. */
function translationsSound(translations: ExperienceTranslation[], defaultLanguage: string | undefined): boolean {
  return (
    new Set(translations.map(each => each.language)).size === translations.length &&
    translations.every(
      each =>
        each.language !== defaultLanguage &&
        checkTranslation(each).isSuccess() &&
        checkTranslation(each).data?.language === each.language,
    )
  );
}
