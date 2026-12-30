import { CommandHandler, ExecutionContext, IOperation, OperationStatus } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { INarrationSounds } from '@Contexts/Trips/Application/Ports/INarrationSounds';
import { INarrationVoice } from '@Contexts/Trips/Application/Ports/INarrationVoice';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';
import { NarrationAnswer } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

import { VoiceVisitGuidesCommandEvent } from './VoiceVisitGuidesCommandEvent';

/** How many narrations one run asks of the voice: a few, so that a run stays short; the next ticks take the rest. */
export const NARRATIONS_PER_RUN = 6;
/** How many guides one run reads that owe a sound. */
const GUIDES_PER_RUN = 3;

/** What the voice answered for one narration of one guide, before the transaction records it. */
type Answered = { visitId: string; stepId: string; key: string; answer: NarrationAnswer };

/**
 * The sweep of ADR 240: the guides' narrations the server's voice still owes are said by it, a few per run, and each sound is kept in
 * the store and recorded on its guide (VisitGuideStepVoiced). A narration the voice did not say counts one attempt, and the run stops
 * there: the voice is asked again at the next run, three times at most for one narration (the storm visit-guide-voice). A server with
 * no voice runs nothing.
 *
 * The voice is asked and the sounds kept before the transaction opens, when the command is handled, so that the write turn is never
 * held while the voice speaks; the transaction then records the answers on the guides, read again. The files no step tells any more
 * (a narration revised, a step removed) are removed from the store once that transaction committed; a sound made for a guide that
 * could not be saved is removed too. One run at a time: a tick that comes while a run is still speaking does nothing.
 */
export class VoiceVisitGuidesCommandHandler extends CommandHandler<VoiceVisitGuidesCommandEvent> {
  readonly #answered = new WeakMap<VoiceVisitGuidesCommandEvent, Answered[]>();
  readonly #unused = new WeakMap<VoiceVisitGuidesCommandEvent, string[]>();
  #running = false;

  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly voice: INarrationVoice,
    private readonly sounds: INarrationSounds,
    private readonly clock: Clock,
    private readonly perRun: number = NARRATIONS_PER_RUN,
  ) {
    super();
  }

  async handle(operation: IOperation<VoiceVisitGuidesCommandEvent>): Promise<IOperation<VoiceVisitGuidesCommandEvent>> {
    if (this.#running || !this.voice.configured) {
      this.#answered.set(operation.event, []);
      try {
        return await super.handle(operation);
      } finally {
        this.#answered.delete(operation.event);
      }
    }
    this.#running = true;
    try {
      const answered = await this.askNext();
      this.#answered.set(operation.event, answered);
      this.#unused.set(operation.event, []);
      const done = await super.handle(operation);
      const made = answered.flatMap(a => (a.answer ? [a.answer.file] : []));
      // Committed, the files no step tells any more go; not committed, the sounds this run made are told by no step.
      await this.removeAll(done.status === OperationStatus.SUCCESS ? (this.#unused.get(operation.event) ?? []) : made);
      return done;
    } finally {
      this.#answered.delete(operation.event);
      this.#unused.delete(operation.event);
      this.#running = false;
    }
  }

  async execute(event: VoiceVisitGuidesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const answered = this.#answered.get(event) ?? [];
    const unused: string[] = [];
    const at = this.clock();
    let voiced = 0;
    let missed = 0;
    for (const visitId of new Set(answered.map(a => a.visitId))) {
      const guide = await this.guides.findByVisit(visitId);
      const mine = answered.filter(a => a.visitId === visitId);
      if (!guide) {
        // Removed while the voice spoke: what it said for it is told by no step.
        unused.push(...mine.flatMap(a => (a.answer ? [a.answer.file] : [])));
        continue;
      }
      for (const { stepId, key, answer } of mine) {
        unused.push(...guide.keepNarration({ stepId, key, answer, at }));
        if (answer) voiced++;
        else missed++;
      }
      unused.push(...guide.forgetUntoldSounds());
      const saved = await this.guides.save(guide);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(guide, context);
    }
    // A retry after a conflict reads the guides again: the files are those of the attempt that commits.
    this.#unused.set(event, unused);
    if (missed)
      context.logger?.warn('The voice did not say a narration of a guide: asked again at the next run', { missed });
    return Result.ok({ voiced, missed });
  }

  /** The next narrations owed, each said by the voice and its sound kept; a voice that does not answer ends the run there. */
  private async askNext(): Promise<Answered[]> {
    const answered: Answered[] = [];
    for (const guide of await this.guides.owingVoices(GUIDES_PER_RUN)) {
      for (const owed of guide.owedNarrations()) {
        if (answered.length >= this.perRun) return answered;
        const said = await this.voice.say(owed.text, owed.language);
        let answer: NarrationAnswer = null;
        if (said.isSuccess()) {
          const file = `guides/${guide.id}/${owed.stepId}-${owed.key}.mp3`;
          const kept = await this.sounds.keep(file, said.data.bytes);
          if (kept.isSuccess()) answer = { file, url: kept.data.url, seconds: said.data.seconds };
        }
        answered.push({ visitId: guide.visitId, stepId: owed.stepId, key: owed.key, answer });
        if (!answer) return answered;
      }
    }
    return answered;
  }

  private async removeAll(files: string[]): Promise<void> {
    for (const file of files) await this.sounds.remove(file);
  }
}
