import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IListingPhotoRewrites, PhotoRewriteOutcome } from '@Contexts/Listings/Application/Ports/IListingPhotoRewrites';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';

import { RewriteListingPhotosCommandEvent } from './RewriteListingPhotosCommandEvent';

/** How many photos one run writes again: a few, so that a run is short and the backfill ends on its own over the next ticks. */
export const PHOTOS_PER_RUN = 10;

/** What became of each photo of a run, and the size of a photo written again. */
type Done = { key: string; outcome: PhotoRewriteOutcome; size?: number; reason?: string }[];

/**
 * The backfill of ADR 160: the listing photos kept before ADR 157 still carry what the phone wrote in them (EXIF, its GPS position),
 * so each is read from the store, written again by the same normaliser as a photo that comes in now, and put back under its own key,
 * at its own address. A photo is written again once: its outcome is recorded, and the next run takes the next ones. The normaliser's
 * refusal (bytes that do not decode, or past the limits) is recorded as `refused` and logged, and the photo is never tried again; it
 * is kept as it was in the store, and the read models stop showing it to anyone but its listing's people. A photo removed before its
 * turn is `gone`. A store that does not answer stops the run, and records nothing for the photo it was on: the next run tries it again.
 *
 * The store is read and written, and the images decoded, before the transaction opens, when the command is handled: the write turn
 * is not held while the store answers or libvips works. The transaction then records the outcomes. A run interrupted between the put
 * and the record writes that photo again on the next run, from bytes with no metadata: the same image, compressed once more.
 */
export class RewriteListingPhotosCommandHandler extends CommandHandler<RewriteListingPhotosCommandEvent> {
  readonly #done = new WeakMap<RewriteListingPhotosCommandEvent, Done>();

  constructor(
    private readonly rewrites: IListingPhotoRewrites,
    private readonly files: IListingPhotoFiles,
    private readonly normaliser: IPhotoNormaliser,
    private readonly clock: Clock,
    private readonly perRun: number = PHOTOS_PER_RUN,
  ) {
    super();
  }

  async handle(
    operation: IOperation<RewriteListingPhotosCommandEvent>,
  ): Promise<IOperation<RewriteListingPhotosCommandEvent>> {
    this.#done.set(operation.event, await this.rewriteNext());
    try {
      return await super.handle(operation);
    } finally {
      this.#done.delete(operation.event);
    }
  }

  async execute(event: RewriteListingPhotosCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const done = this.#done.get(event) ?? (await this.rewriteNext());
    const at = this.clock();
    for (const { key, outcome, size, reason } of done) {
      if (outcome === 'refused') {
        context.logger?.warn('A listing photo kept before ADR 157 could not be written again: hidden, kept as it was', {
          key,
          reason,
        });
      }
      await this.rewrites.record(key, outcome, at, size);
    }
    const count = (outcome: PhotoRewriteOutcome) => done.filter(each => each.outcome === outcome).length;
    return Result.ok({ rewritten: count('rewritten'), refused: count('refused'), gone: count('gone') });
  }

  /** The next photos owed, each read, written again and put back; a store that fails ends the run where it is. */
  private async rewriteNext(): Promise<Done> {
    const done: Done = [];
    for (const { key, type } of await this.rewrites.owed(this.perRun)) {
      if (type === null) {
        done.push({ key, outcome: 'gone' });
        continue;
      }
      if (!ListingPhotoFile.isType(type)) {
        done.push({ key, outcome: 'refused', reason: `kept as ${type}` });
        continue;
      }
      const read = await this.files.read(key);
      if (read.isFailure()) break;
      if (read.data === null) {
        done.push({ key, outcome: 'gone' });
        continue;
      }
      const normalised = await this.normaliser.normalise({ type, bytes: read.data.bytes });
      if (normalised.isFailure()) {
        done.push({
          key,
          outcome: 'refused',
          reason: String((normalised.error as { type?: string }).type ?? 'refused'),
        });
        continue;
      }
      const put = await this.files.put(key, { type: normalised.data.type, bytes: normalised.data.bytes });
      if (put.isFailure()) break;
      done.push({ key, outcome: 'rewritten', size: normalised.data.bytes.length });
    }
    return done;
  }
}
