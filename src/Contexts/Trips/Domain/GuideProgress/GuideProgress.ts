import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { GuideProgressSnapshot } from './DTOs';
import {
  VisitGuideCompletedEvent,
  VisitGuideProgressResetEvent,
  VisitGuideStartedEvent,
  VisitGuideStepCompletedEvent,
} from './GuideProgressEvents';
import { UnknownGuideStep } from './GuideProgressExceptions';

/**
 * Where one traveller is in a visit's guide (ADR 239): the step they are at and the steps they finished, theirs alone — a companion's
 * progress never moves theirs. It names steps by the ids the guide keeps while it is revised, so it survives a revision; a step a
 * revision removed is no longer counted. Each behaviour is given the guide's steps as they are now. Finishing every step finishes the
 * guide, never the visit: a visit is marked done by a member, not by a guide read.
 */
export class GuideProgress extends AggregateRoot {
  readonly #tripId: string | null;
  readonly #visitId: string;
  readonly #accountId: string;
  #currentStepId: string | null;
  #completedStepIds: string[];
  #startedAt: string | null;
  #completedAt: string | null;
  #updatedAt: string;

  private constructor(id: Id, version: number, s: Omit<GuideProgressSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#tripId = s.tripId;
    this.#visitId = s.visitId;
    this.#accountId = s.accountId;
    this.#currentStepId = s.currentStepId;
    this.#completedStepIds = s.completedStepIds;
    this.#startedAt = s.startedAt;
    this.#completedAt = s.completedAt;
    this.#updatedAt = s.updatedAt;
  }

  /** A traveller's progress before they start: no step, nothing finished. Records nothing until they act. */
  static begin(input: { tripId: string | null; visitId: string; accountId: string; at: Date }): GuideProgress {
    return new GuideProgress(Id.generate(), 0, {
      tripId: input.tripId,
      visitId: input.visitId,
      accountId: input.accountId,
      currentStepId: null,
      completedStepIds: [],
      startedAt: null,
      completedAt: null,
      updatedAt: input.at.toISOString(),
    });
  }

  /** Rebuilds a progress from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: GuideProgressSnapshot): GuideProgress {
    const { id, version, ...rest } = snapshot;
    if (!rest.visitId || !rest.accountId || !Array.isArray(rest.completedStepIds))
      throw new Error(`Corrupted guide progress ${id}`);
    return new GuideProgress(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  /**
   * Starts the guide, or resumes it (ADR 239): at the step named, else where they were, else at the first step they have not finished,
   * else at the first. Starting where they already are changes nothing. Refused UnknownGuideStep.
   */
  start(input: { stepId?: string | null; steps: string[]; at: Date }): IResult<string> {
    const named = input.stepId ?? null;
    if (named !== null && !input.steps.includes(named)) return Result.fail(new UnknownGuideStep(named));
    const done = this.#done(input.steps);
    const here = this.#currentStepId && input.steps.includes(this.#currentStepId) ? this.#currentStepId : null;
    const step = named ?? here ?? input.steps.find(s => !done.includes(s)) ?? input.steps[0];
    if (step === this.#currentStepId && this.#startedAt) return Result.ok(step);
    const at = input.at.toISOString();
    this.#currentStepId = step;
    this.#startedAt ??= at;
    this.#updatedAt = at;
    this.record(VisitGuideStartedEvent.set({ ...this.#fact(at), stepId: step }));
    return Result.ok(step);
  }

  /**
   * Finishes a step: they are then at the next step they have not finished, after it in the guide's order, else before it; with none
   * left, the guide is finished. Finishing a step again changes nothing. Refused UnknownGuideStep.
   */
  completeStep(input: { stepId: string; steps: string[]; at: Date }): IResult<string | null> {
    if (!input.steps.includes(input.stepId)) return Result.fail(new UnknownGuideStep(input.stepId));
    if (this.#completedStepIds.includes(input.stepId)) return Result.ok(this.#currentStepId);
    const at = input.at.toISOString();
    this.#completedStepIds = [...this.#completedStepIds, input.stepId];
    const done = this.#done(input.steps);
    const index = input.steps.indexOf(input.stepId);
    const ordered = [...input.steps.slice(index + 1), ...input.steps.slice(0, index)];
    this.#currentStepId = ordered.find(s => !done.includes(s)) ?? null;
    this.#startedAt ??= at;
    this.#updatedAt = at;
    this.record(VisitGuideStepCompletedEvent.set({ ...this.#fact(at), stepId: input.stepId }));
    if (this.#currentStepId === null && !this.#completedAt) {
      this.#completedAt = at;
      this.record(VisitGuideCompletedEvent.set(this.#fact(at)));
    }
    return Result.ok(this.#currentStepId);
  }

  /** Sets their progress back to nothing; a companion's stays. Resetting nothing records nothing. */
  reset(input: { at: Date }): IResult<string> {
    if (!this.#startedAt && !this.#completedStepIds.length) return Result.ok(this.id);
    const at = input.at.toISOString();
    this.#currentStepId = null;
    this.#completedStepIds = [];
    this.#startedAt = null;
    this.#completedAt = null;
    this.#updatedAt = at;
    this.record(VisitGuideProgressResetEvent.set(this.#fact(at)));
    return Result.ok(this.id);
  }

  toSnapshot(): GuideProgressSnapshot {
    return {
      id: this.id,
      version: this.version,
      tripId: this.#tripId,
      visitId: this.#visitId,
      accountId: this.#accountId,
      currentStepId: this.#currentStepId,
      completedStepIds: this.#completedStepIds,
      startedAt: this.#startedAt,
      completedAt: this.#completedAt,
      updatedAt: this.#updatedAt,
    };
  }

  /** The steps of the guide as it is now that they finished. */
  #done(steps: string[]): string[] {
    return this.#completedStepIds.filter(s => steps.includes(s));
  }

  #fact(at: string) {
    return { progressId: this.id, tripId: this.#tripId, visitId: this.#visitId, accountId: this.#accountId, at };
  }
}

/** A progress as its traveller reads it, against the guide's steps as they are now (ADR 239). */
export type GuideProgressView = {
  currentStepId: string | null;
  completedStepIds: string[];
  completedSteps: number;
  startedAt: string | null;
  completedAt: string | null;
};

export function progressView(snapshot: GuideProgressSnapshot | null, steps: string[]): GuideProgressView {
  if (!snapshot)
    return { currentStepId: null, completedStepIds: [], completedSteps: 0, startedAt: null, completedAt: null };
  const done = steps.filter(s => snapshot.completedStepIds.includes(s));
  return {
    currentStepId: snapshot.currentStepId && steps.includes(snapshot.currentStepId) ? snapshot.currentStepId : null,
    completedStepIds: done,
    completedSteps: done.length,
    startedAt: snapshot.startedAt,
    completedAt: done.length === steps.length && steps.length ? snapshot.completedAt : null,
  };
}
