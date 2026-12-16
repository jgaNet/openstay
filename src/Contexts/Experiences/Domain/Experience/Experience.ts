import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { TermsStanding, acceptedTerms } from './AcceptedTerms';
import {
  EXPERIENCE_STATUSES,
  ExperienceAccess,
  ExperienceDescription,
  ExperiencePlace,
  ExperienceSnapshot,
  ExperienceStatus,
} from './DTOs';
import {
  ExperienceAccessSetEvent,
  ExperienceDescribedEvent,
  ExperienceDraftedEvent,
  ExperienceLocatedEvent,
  ExperiencePublishedEvent,
} from './ExperienceEvents';
import {
  ExperienceAccessMissing,
  ExperienceCannotBePublished,
  ExperienceDescriptionMissing,
  ExperienceLocationMissing,
  NotAnExperienceOrganiser,
} from './ExperienceExceptions';
import { checkAccess, checkDescription, checkPlace } from './ExperienceRules';
import { ExperienceActor, ExperienceOrganiser, mayChange } from './Organiser';

/**
 * An experience — an activity, an event, a place to see — of the catalogue (ADR 154, ADR 155, the experience-catalog storm): drafted by
 * an account for itself or for an organisation it owns or manages, described in a language, placed on the map with the time zone of its
 * place, given an access mode, and published once its checklist is complete and its publisher accepted the terms in force. Its id is
 * born here. Translations, prices, photos, schedules and moderation come with later slices of the storm.
 */
export class Experience extends AggregateRoot {
  readonly #organiser: ExperienceOrganiser;
  readonly #draftedAt: string;
  #status: ExperienceStatus;
  #description: ExperienceDescription | null;
  #place: ExperiencePlace | null;
  #access: ExperienceAccess | null;
  #publishedAt: string | null;

  private constructor(id: Id, version: number, s: Omit<ExperienceSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#organiser = { accountId: s.accountId, organisationId: s.organisationId };
    this.#draftedAt = s.draftedAt;
    this.#status = s.status;
    this.#description = s.description ? { ...s.description, categories: [...s.description.categories] } : null;
    this.#place = s.place ? { ...s.place } : null;
    this.#access = s.access ? { ...s.access } : null;
    this.#publishedAt = s.publishedAt;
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
      draftedAt: at,
      publishedAt: null,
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
    if (rest.status === 'published' && (!rest.description || !rest.place || !rest.access || !rest.publishedAt)) {
      throw corrupted('published without its checklist');
    }
    return new Experience(new Id(id), version, rest);
  }

  get organiser(): ExperienceOrganiser {
    return { ...this.#organiser };
  }

  get status(): ExperienceStatus {
    return this.#status;
  }

  /** Its organiser says what the experience says of itself, replacing what it said. */
  describe(by: ExperienceActor, description: ExperienceDescription, at: Date): IResult<string> {
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());

    this.#description = { ...description, categories: [...description.categories] };
    this.record(ExperienceDescribedEvent.set({ experienceId: this._id.value, by: by.id.value, at: at.toISOString() }));
    return Result.ok(this._id.value);
  }

  /** Its organiser places the experience on the map, or moves it, with its address and the time zone of its place. */
  locate(by: ExperienceActor, place: ExperiencePlace, at: Date): IResult<string> {
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());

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
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());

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
   * Its organiser publishes a draft once its checklist is complete — described, placed, its access mode set — each missing step
   * refused by its own name, in that order — and once the publisher accepted the terms in force (`terms`, as Accounts says it when the
   * command runs; request 98). An experience already published is not published again.
   */
  publish(by: ExperienceActor, terms: TermsStanding, at: Date): IResult<string> {
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());
    if (this.#status !== 'draft') return Result.fail(new ExperienceCannotBePublished(this.#status));
    if (!this.#description) return Result.fail(new ExperienceDescriptionMissing());
    if (!this.#place) return Result.fail(new ExperienceLocationMissing());
    if (!this.#access) return Result.fail(new ExperienceAccessMissing());
    const accepted = acceptedTerms(terms);
    if (accepted.isFailure()) return Result.fail(accepted.error);

    this.#status = 'published';
    this.#publishedAt = at.toISOString();
    this.record(ExperiencePublishedEvent.set({ experienceId: this._id.value, by: by.id.value, at: this.#publishedAt }));
    return Result.ok(this._id.value);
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
      draftedAt: this.#draftedAt,
      publishedAt: this.#publishedAt,
    };
  }
}
