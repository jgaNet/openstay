import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { GuideOffered, TakenGuideSnapshot } from './DTOs';
import { SharedGuideLeftEvent, SharedGuideTakenEvent } from './TakenGuideEvents';
import { GuideNotShared, GuideOfAnotherCard, VisitHasGuide, VisitWithoutCard } from './TakenGuideExceptions';

/**
 * A visit that follows a guide another trip shared (ADR 242): one per visit, beside the trip as the visit's own guide is. The visit reads
 * the guide as its author keeps it, revisions and sounds included; where each member is in it stays theirs. It goes when the visit leaves
 * it, or goes.
 */
export class TakenGuide extends AggregateRoot {
  readonly #tripId: string;
  readonly #visitId: string;
  readonly #guideId: string;
  readonly #takenBy: string;
  readonly #takenAt: string;
  #left = false;

  private constructor(id: Id, version: number, s: Omit<TakenGuideSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#tripId = s.tripId;
    this.#visitId = s.visitId;
    this.#guideId = s.guideId;
    this.#takenBy = s.takenBy;
    this.#takenAt = s.takenAt;
  }

  /**
   * Takes a shared guide for a visit (ADR 242): a visit kept from a card, with no guide of its own, takes a guide shared of the same
   * card. Refused VisitWithoutCard, VisitHasGuide, GuideNotShared, GuideOfAnotherCard.
   */
  static take(input: {
    tripId: string;
    visitId: string;
    /** The id of the card the visit was kept from, if it was. */
    visitSourceId: string | null;
    /** Whether the visit has a guide of its own. */
    ownGuide: boolean;
    guide: GuideOffered;
    by: string;
    at: Date;
  }): IResult<TakenGuide> {
    if (!input.visitSourceId) return Result.fail(new VisitWithoutCard());
    if (input.ownGuide) return Result.fail(new VisitHasGuide());
    if (!input.guide.shared) return Result.fail(new GuideNotShared());
    if (input.guide.sourceId !== input.visitSourceId) return Result.fail(new GuideOfAnotherCard());
    const at = input.at.toISOString();
    const taken = new TakenGuide(Id.generate(), 0, {
      tripId: input.tripId,
      visitId: input.visitId,
      guideId: input.guide.id,
      takenBy: input.by,
      takenAt: at,
    });
    taken.record(SharedGuideTakenEvent.set(taken.#fact(input.by, at)));
    return Result.ok(taken);
  }

  /** Rebuilds a taken guide from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: TakenGuideSnapshot): TakenGuide {
    const { id, version, ...rest } = snapshot;
    if (!rest.tripId || !rest.visitId || !rest.guideId) throw new Error(`Corrupted taken guide ${id}`);
    return new TakenGuide(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  get tripId(): string {
    return this.#tripId;
  }

  get guideId(): string {
    return this.#guideId;
  }

  get visitId(): string {
    return this.#visitId;
  }

  get left(): boolean {
    return this.#left;
  }

  /** The visit leaves the guide; its repository deletes it once saved. Leaving it again records nothing. */
  stopFollowing(input: { by: string; at: Date }): IResult<string> {
    if (this.#left) return Result.ok(this.id);
    this.#left = true;
    this.record(SharedGuideLeftEvent.set(this.#fact(input.by, input.at.toISOString())));
    return Result.ok(this.id);
  }

  toSnapshot(): TakenGuideSnapshot {
    return {
      id: this.id,
      version: this.version,
      tripId: this.#tripId,
      visitId: this.#visitId,
      guideId: this.#guideId,
      takenBy: this.#takenBy,
      takenAt: this.#takenAt,
    };
  }

  #fact(by: string, at: string) {
    return { takenId: this.id, tripId: this.#tripId, visitId: this.#visitId, guideId: this.#guideId, by, at };
  }
}
