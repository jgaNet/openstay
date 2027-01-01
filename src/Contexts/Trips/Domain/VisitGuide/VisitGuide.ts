import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { GuideContent, StepSound, StepVoice, VisitGuideInput, VisitGuideSnapshot } from './DTOs';
import {
  VisitGuideMovedEvent,
  VisitGuideRemovedEvent,
  VisitGuideRevisedEvent,
  VisitGuideSavedEvent,
  VisitGuideSharedEvent,
  VisitGuideStepVoicedEvent,
  VisitGuideUnsharedEvent,
  VisitGuideVoicedEvent,
} from './VisitGuideEvents';
import { GuideChanged, GuideWithoutCard, NotGuideAuthor } from './VisitGuideExceptions';
import { checkGuide, narrationKey, sameContent, toldOf, VOICE_ATTEMPTS, voiced } from './VisitGuideRules';

/** A step's narration still owed a sound (ADR 240): what to say, in which language, under which key. */
export type NarrationOwed = { stepId: string; key: string; language: string; text: string };

/** What the voice answered for a narration: the sound kept in the store, or nothing (it did not answer). */
export type NarrationAnswer = { file: string; url: string; seconds: number } | null;

/** What saving a guide did: its id, the version it is now at, and whether anything changed. */
export type GuideSaved = { id: string; version: number; changed: boolean };

/**
 * The guide of one visit of a trip (ADR 238): a walk in steps, each telling what happened there, what to see and to know, a text to
 * listen to and the sources it was read in. It is an aggregate of its own beside the trip, so that a trip changed does not rewrite
 * its guides and a guide written does not lock its trip; any member of the trip writes it, all of it at once, and every member reads
 * the same guide. Its steps keep their ids while it is revised. Its id is born here; it belongs to its visit while the visit is
 * there, and goes with it. A guide of an entry of an agenda (ADR 243) keeps its agenda's owner instead of a trip: theirs alone, it
 * follows the entry into a trip and back.
 */
export class VisitGuide extends AggregateRoot {
  #tripId: string | null;
  #ownerId: string | null;
  readonly #visitId: string;
  #content: GuideContent;
  readonly #createdBy: string;
  readonly #createdAt: string;
  #updatedBy: string;
  #updatedAt: string;
  #removed = false;
  #voices: StepVoice[];
  #announceTo: string | null;
  readonly #sourceId: string | null;
  #sharedAt: string | null;
  #retiredAt: string | null;

  private constructor(id: Id, version: number, s: Omit<VisitGuideSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#tripId = s.tripId ?? null;
    this.#ownerId = s.ownerId ?? null;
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
    this.#voices = s.voices ?? [];
    this.#announceTo = s.announceTo ?? null;
    this.#sourceId = s.sourceId ?? null;
    this.#sharedAt = s.sharedAt ?? null;
    this.#retiredAt = s.retiredAt ?? null;
  }

  /**
   * Writes the first guide of a visit of a trip, or of an entry of an agenda (ADR 243, `ownerId` its owner), at the version expected if
   * one is (0: none yet). Refused InvalidGuide, GuideChanged.
   */
  static write(input: {
    tripId?: string | null;
    ownerId?: string | null;
    visitId: string;
    by: string;
    guide: VisitGuideInput;
    expectedVersion?: number | null;
    /** The id of the card the visit was kept from (ADR 242), if it was. */
    sourceId?: string | null;
    at: Date;
  }): IResult<VisitGuide> {
    const expected = input.expectedVersion ?? null;
    if (expected !== null && expected !== 0) return Result.fail(new GuideChanged(expected, 0));
    const content = checkGuide(input.guide);
    if (content.isFailure()) return content;
    const at = input.at.toISOString();
    const tripId = input.tripId ?? null;
    const guide = new VisitGuide(Id.generate(), 0, {
      tripId,
      ownerId: tripId === null ? (input.ownerId ?? null) : null,
      visitId: input.visitId,
      ...content.data,
      createdBy: input.by,
      createdAt: at,
      updatedBy: input.by,
      updatedAt: at,
      voices: [],
      announceTo: voiced(content.data.language) ? input.by : null,
      sourceId: input.sourceId ?? null,
      sharedAt: null,
      retiredAt: null,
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
    if (!(rest.tripId || rest.ownerId) || !rest.visitId || !Array.isArray(rest.steps) || !Array.isArray(rest.sources))
      throw new Error(`Corrupted visit guide ${id}`);
    return new VisitGuide(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  /** The trip whose visit it guides; null while it guides an entry of an agenda (ADR 243). */
  get tripId(): string | null {
    return this.#tripId;
  }

  /** The owner of the agenda whose entry it guides (ADR 243); null while it guides a visit of a trip. */
  get ownerId(): string | null {
    return this.#ownerId;
  }

  get visitId(): string {
    return this.#visitId;
  }

  get removed(): boolean {
    return this.#removed;
  }

  /** The id of the card its visit was kept from (ADR 242), if it was. */
  get sourceId(): string | null {
    return this.#sourceId;
  }

  /** Whether its author shares it with the travellers who keep the same card (ADR 242). */
  get shared(): boolean {
    return this.#sharedAt !== null;
  }

  /** Whether its author removed it while travellers followed it (ADR 242): it is no longer its visit's. */
  get retired(): boolean {
    return this.#retiredAt !== null;
  }

  /**
   * Follows its entry (ADR 243): into the trip it was attached to, or back to its owner's agenda. Moved where it already is, or retired
   * from its visit (ADR 242), it records nothing. A guide that leaves for an agenda is no longer shared: an agenda is its owner's alone.
   */
  moveTo(input: { tripId: string; at: Date } | { ownerId: string; at: Date }): IResult<string> {
    if (this.#retiredAt !== null || this.#removed) return Result.ok(this.id);
    const tripId = 'tripId' in input ? input.tripId : null;
    const ownerId = 'ownerId' in input ? input.ownerId : null;
    if (tripId === this.#tripId && ownerId === this.#ownerId) return Result.ok(this.id);
    this.#tripId = tripId;
    this.#ownerId = ownerId;
    if (ownerId !== null) this.#sharedAt = null;
    this.record(
      VisitGuideMovedEvent.set({
        guideId: this.id,
        visitId: this.#visitId,
        tripId,
        ownerId,
        at: input.at.toISOString(),
      }),
    );
    return Result.ok(this.id);
  }

  /**
   * Shares the guide with the travellers who keep the same card (ADR 242): only its author does, and only a guide of a visit kept from a
   * card. Shared already, it records nothing. Refused NotGuideAuthor, GuideWithoutCard.
   */
  share(input: { by: string; at: Date }): IResult<string> {
    if (input.by !== this.#createdBy) return Result.fail(new NotGuideAuthor());
    if (!this.#sourceId || this.#tripId === null) return Result.fail(new GuideWithoutCard());
    if (this.#sharedAt !== null) return Result.ok(this.id);
    const at = input.at.toISOString();
    this.#sharedAt = at;
    this.record(VisitGuideSharedEvent.set({ ...this.#fact(input.by, at), sourceId: this.#sourceId }));
    return Result.ok(this.id);
  }

  /**
   * Stops sharing the guide (ADR 242): those who took it keep it, no one else is offered it. Only its author does; not shared, it
   * records nothing. Refused NotGuideAuthor.
   */
  unshare(input: { by: string; at: Date }): IResult<string> {
    if (input.by !== this.#createdBy) return Result.fail(new NotGuideAuthor());
    if (this.#sharedAt === null) return Result.ok(this.id);
    this.#sharedAt = null;
    this.record(VisitGuideUnsharedEvent.set(this.#fact(input.by, input.at.toISOString())));
    return Result.ok(this.id);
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
    this.#announceTo = voiced(content.data.language) ? input.by : null;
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

  /**
   * Removes the guide from its visit; its repository deletes it once saved. One that travellers took (ADR 242) leaves its visit instead,
   * is no longer shared and stays, sounds and all, to be read by them. Removing it again records nothing.
   */
  remove(input: { by: string; at: Date; taken?: boolean }): IResult<string> {
    if (this.#removed || this.#retiredAt !== null) return Result.ok(this.id);
    const at = input.at.toISOString();
    if (input.taken) {
      this.#retiredAt = at;
      this.#sharedAt = null;
      this.#announceTo = null;
    } else this.#removed = true;
    this.record(
      VisitGuideRemovedEvent.set({
        ...this.#fact(input.by, at),
        soundFiles: input.taken ? [] : this.#voices.map(v => v.file).filter((f): f is string => f !== null),
      }),
    );
    return Result.ok(this.id);
  }

  /**
   * The steps whose narration the server's voice still owes a sound (ADR 240): in a language it tells, with no sound made for what the
   * step says now, and not given up after the attempts for this narration. A revised narration is owed again.
   */
  owedNarrations(): NarrationOwed[] {
    if (!voiced(this.#content.language)) return [];
    const owed: NarrationOwed[] = [];
    for (const step of this.#content.steps) {
      const text = toldOf(step);
      const key = narrationKey(this.#content.language, text);
      const voice = this.#voices.find(v => v.stepId === step.id);
      if (voice && voice.key === key && (voice.file !== null || voice.attempts >= VOICE_ATTEMPTS)) continue;
      owed.push({ stepId: step.id, key, language: this.#content.language, text });
    }
    return owed;
  }

  /**
   * Keeps what the voice answered for a step's narration (ADR 240): its sound, recorded as told (VisitGuideStepVoiced), or one more
   * attempt when it did not answer. An answer for a narration the step no longer says, or for a step the guide no longer has, changes
   * nothing. Answers the files no step tells any more, to remove from the store once the guide is saved.
   */
  keepNarration(input: { stepId: string; key: string; answer: NarrationAnswer; at: Date }): string[] {
    const step = this.#content.steps.find(s => s.id === input.stepId);
    if (!step || narrationKey(this.#content.language, toldOf(step)) !== input.key) {
      return input.answer ? [input.answer.file] : [];
    }
    const before = this.#voices.find(v => v.stepId === input.stepId);
    const same = before?.key === input.key ? before : undefined;
    const attempts = (same?.attempts ?? 0) + 1;
    let voice: StepVoice;
    let unused: string[];
    if (input.answer) {
      voice = { stepId: step.id, key: input.key, ...input.answer, attempts };
      unused = before?.file ? [before.file] : [];
    } else {
      voice = same
        ? { ...same, attempts }
        : { stepId: step.id, key: input.key, file: null, url: null, seconds: null, attempts };
      unused = !same && before?.file ? [before.file] : [];
    }
    this.#voices = [...this.#voices.filter(v => v.stepId !== step.id), voice];
    if (input.answer) {
      this.record(
        VisitGuideStepVoicedEvent.set({
          guideId: this.id,
          tripId: this.#tripId,
          visitId: this.#visitId,
          stepId: step.id,
          seconds: input.answer.seconds,
          at: input.at.toISOString(),
        }),
      );
    }
    this.#announceOnceTold(input.at);
    return unused;
  }

  /**
   * Once the voice owes nothing more (the guide-voice-ready storm), the member who wrote or revised the guide is told, once, when at
   * least one step has its sound; a guide none of whose steps could be said tells nobody. Sounds made again by the server alone (a new
   * way of reading) tell nobody: there is no one to tell.
   */
  #announceOnceTold(at: Date): void {
    if (!this.#announceTo || this.owedNarrations().length > 0) return;
    const told = this.sounds().size;
    if (told > 0) {
      this.record(
        VisitGuideVoicedEvent.set({
          id: Id.generate().value,
          guideId: this.id,
          tripId: this.#tripId,
          visitId: this.#visitId,
          accountId: this.#announceTo,
          title: this.#content.title,
          steps: told,
          at: at.toISOString(),
        }),
      );
    }
    this.#announceTo = null;
  }

  /** Forgets the sounds of the steps a revision removed (ADR 240), and answers their files, to remove from the store once saved. */
  forgetUntoldSounds(): string[] {
    const steps = new Set(this.#content.steps.map(s => s.id));
    const untold = this.#voices.filter(v => !steps.has(v.stepId));
    this.#voices = this.#voices.filter(v => steps.has(v.stepId));
    return untold.map(v => v.file).filter((f): f is string => f !== null);
  }

  /** Each step's sound, when the server's voice made one for what the step says now (ADR 240), by step id. */
  sounds(): Map<string, StepSound> {
    return soundsOf(this.toSnapshot());
  }

  toSnapshot(): VisitGuideSnapshot {
    return {
      id: this.id,
      version: this.version,
      tripId: this.#tripId,
      ownerId: this.#ownerId,
      visitId: this.#visitId,
      ...this.#content,
      createdBy: this.#createdBy,
      createdAt: this.#createdAt,
      updatedBy: this.#updatedBy,
      updatedAt: this.#updatedAt,
      voices: this.#voices,
      announceTo: this.#announceTo,
      sourceId: this.#sourceId,
      sharedAt: this.#sharedAt,
      retiredAt: this.#retiredAt,
    };
  }

  #fact(by: string, at: string) {
    return { guideId: this.id, tripId: this.#tripId, visitId: this.#visitId, by, at };
  }
}

/** Whether the server's voice still owes a guide as it is kept a step's sound (ADR 241). */
export function owesNarrations(guide: VisitGuideSnapshot): boolean {
  return VisitGuide.fromSnapshot(guide).owedNarrations().length > 0;
}

/** Each step's sound in a guide as it is kept, when it was made for what the step says now (ADR 240), by step id. */
export function soundsOf(guide: Pick<VisitGuideSnapshot, 'language' | 'steps' | 'voices'>): Map<string, StepSound> {
  const sounds = new Map<string, StepSound>();
  for (const step of guide.steps) {
    const voice = guide.voices.find(v => v.stepId === step.id);
    if (!voice?.url || voice.seconds === null) continue;
    if (voice.key !== narrationKey(guide.language, toldOf(step))) continue;
    sounds.set(step.id, { url: voice.url, seconds: voice.seconds });
  }
  return sounds;
}
