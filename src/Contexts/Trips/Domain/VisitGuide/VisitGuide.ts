import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { GuideContent, VisitGuideInput, VisitGuideSnapshot } from './DTOs';
import { VisitGuideRemovedEvent, VisitGuideRevisedEvent, VisitGuideSavedEvent } from './VisitGuideEvents';
import { GuideChanged } from './VisitGuideExceptions';
import { checkGuide, sameContent } from './VisitGuideRules';

/** What saving a guide did: its id, the version it is now at, and whether anything changed. */
export type GuideSaved = { id: string; version: number; changed: boolean };

/**
 * The guide of one visit of a trip (ADR 238): a walk in steps, each telling what happened there, what to see and to know, a text to
 * listen to and the sources it was read in. It is an aggregate of its own beside the trip, so that a trip changed does not rewrite
 * its guides and a guide written does not lock its trip; any member of the trip writes it, all of it at once, and every member reads
 * the same guide. Its steps keep their ids while it is revised. Its id is born here; it belongs to its visit while the visit is
 * there, and goes with it.
 */
export class VisitGuide extends AggregateRoot {
  readonly #tripId: string;
  readonly #visitId: string;
  #content: GuideContent;
  readonly #createdBy: string;
  readonly #createdAt: string;
  #updatedBy: string;
  #updatedAt: string;
  #removed = false;

  private constructor(id: Id, version: number, s: Omit<VisitGuideSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#tripId = s.tripId;
    this.#visitId = s.visitId;
    this.#content = {
      language: s.language,
      title: s.title,
      introduction: s.introduction,
      minutes: s.minutes,
      steps: s.steps,
      sources: s.sources,
    };
    this.#createdBy = s.createdBy;
    this.#createdAt = s.createdAt;
    this.#updatedBy = s.updatedBy;
    this.#updatedAt = s.updatedAt;
  }

  /** Writes the first guide of a visit, at the version expected if one is (0: none yet). Refused InvalidGuide, GuideChanged. */
  static write(input: {
    tripId: string;
    visitId: string;
    by: string;
    guide: VisitGuideInput;
    expectedVersion?: number | null;
    at: Date;
  }): IResult<VisitGuide> {
    const expected = input.expectedVersion ?? null;
    if (expected !== null && expected !== 0) return Result.fail(new GuideChanged(expected, 0));
    const content = checkGuide(input.guide);
    if (content.isFailure()) return content;
    const at = input.at.toISOString();
    const guide = new VisitGuide(Id.generate(), 0, {
      tripId: input.tripId,
      visitId: input.visitId,
      ...content.data,
      createdBy: input.by,
      createdAt: at,
      updatedBy: input.by,
      updatedAt: at,
    });
    guide.record(
      VisitGuideSavedEvent.set({
        ...guide.#fact(input.by, at),
        steps: content.data.steps.length,
        sources: content.data.sources.length,
      }),
    );
    return Result.ok(guide);
  }

  /** Rebuilds a guide from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: VisitGuideSnapshot): VisitGuide {
    const { id, version, ...rest } = snapshot;
    if (!rest.tripId || !rest.visitId || !Array.isArray(rest.steps) || !Array.isArray(rest.sources))
      throw new Error(`Corrupted visit guide ${id}`);
    return new VisitGuide(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  get tripId(): string {
    return this.#tripId;
  }

  get visitId(): string {
    return this.#visitId;
  }

  get removed(): boolean {
    return this.#removed;
  }

  /**
   * Writes the guide again, all of it (ADR 238), at the version expected if one is: a step given its id, or the title of a step of
   * the guide, stays that step. The same guide given again changes nothing and records nothing, so a save sent twice is one save.
   * Refused InvalidGuide, GuideChanged.
   */
  revise(input: {
    by: string;
    guide: VisitGuideInput;
    expectedVersion?: number | null;
    at: Date;
  }): IResult<GuideSaved> {
    const expected = input.expectedVersion ?? null;
    const content = checkGuide(input.guide, this.#content.steps);
    if (content.isFailure()) return content;
    if (sameContent(content.data, this.#content))
      return Result.ok({ id: this.id, version: this.version, changed: false });
    if (expected !== null && expected !== this.version) return Result.fail(new GuideChanged(expected, this.version));
    const at = input.at.toISOString();
    this.#content = content.data;
    this.#updatedBy = input.by;
    this.#updatedAt = at;
    this.record(
      VisitGuideRevisedEvent.set({
        ...this.#fact(input.by, at),
        version: this.version + 1,
        steps: content.data.steps.length,
        sources: content.data.sources.length,
      }),
    );
    return Result.ok({ id: this.id, version: this.version + 1, changed: true });
  }

  /** Removes the guide; its repository deletes it once saved. Removing it again records nothing. */
  remove(input: { by: string; at: Date }): IResult<string> {
    if (this.#removed) return Result.ok(this.id);
    this.#removed = true;
    this.record(VisitGuideRemovedEvent.set(this.#fact(input.by, input.at.toISOString())));
    return Result.ok(this.id);
  }

  toSnapshot(): VisitGuideSnapshot {
    return {
      id: this.id,
      version: this.version,
      tripId: this.#tripId,
      visitId: this.#visitId,
      ...this.#content,
      createdBy: this.#createdBy,
      createdAt: this.#createdAt,
      updatedBy: this.#updatedBy,
      updatedAt: this.#updatedAt,
    };
  }

  #fact(by: string, at: string) {
    return { guideId: this.id, tripId: this.#tripId, visitId: this.#visitId, by, at };
  }
}
