import { createHash } from 'node:crypto';

import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Exception, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingPhoto, MAX_LISTING_PHOTOS } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { InvalidPhotoImport, TooManyPhotos } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { IPhotoNormaliser, NormalisedPhoto } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { listingPages } from '@Contexts/Listings/Application/ListingPages';
import { photoAnswer, ListingPhotoAnswer } from '@Contexts/Listings/Application/ListingPhotos';

import { ImportListingPhotosCommandEvent, PhotoImportFile } from './ImportListingPhotosCommandEvent';

/** The most files an import names, and the most it reads at once. */
export const MAX_IMPORTED_FILES = MAX_LISTING_PHOTOS;
const PARALLEL_READS = 4;

/** What the host can do about a file the import rejected: what an assistant tells them. */
export type ImportAction = 'retry' | 'send_again' | 'choose_another_file' | 'use_upload_page' | 'remove_photos';

export type ImportedFile =
  | { fileId: string; status: 'uploaded' | 'alreadyImported'; photoId: string; url: string }
  | { fileId: string; status: 'rejected'; error: { code: string; message: string; action: ImportAction } };

export interface ImportListingPhotosAnswer {
  listingId: string;
  listingStatus: string;
  results: ImportedFile[];
  summary: {
    requested: number;
    uploaded: number;
    alreadyImported: number;
    rejected: number;
    totalPhotos: number;
    remainingSlots: number;
  };
  photos: ListingPhotoAnswer[];
  uploadPage: string;
}

/** What each refusal of a file asks of the host; a refusal not named here is one to send again. */
const ACTIONS: Record<string, ImportAction> = {
  UnsupportedPhotoType: 'choose_another_file',
  InvalidPhotoSize: 'choose_another_file',
  InvalidPhotoName: 'choose_another_file',
  InvalidPhotoDimensions: 'choose_another_file',
  InvalidPhotoContent: 'choose_another_file',
  PhotoUrlNotAllowed: 'use_upload_page',
  PhotoUnreachable: 'send_again',
  TooManyPhotos: 'remove_photos',
  PhotoStoreUnavailable: 'retry',
  PhotosNotConfigured: 'use_upload_page',
};

type Read = { file: ListingPhotoFile; photo: NormalisedPhoto; sha256: string; ms: { read: number; process: number } };

/**
 * The host, or a manager of its organisation, imports files an assistant passes into a listing (feature import-listing-photos). Who
 * acts and the listing's state are decided before a byte is read; each file new to the listing is then read through the guarded port
 * (`IPhotoFetcher`, ADR 108), held to the rules of a photo (`ListingPhotoFile`), decoded, turned upright and stripped of its metadata
 * (`IPhotoNormaliser`), kept, and added in the order given by the listing's one behaviour, `addPhoto`, with its source and its hash.
 * A file already on the listing — by its source, or by its bytes once normalised — adds nothing and is answered alreadyImported. Each
 * file is answered on its own; the import is refused whole only when it cannot start. Every object an attempt kept is removed again
 * if the listing refuses it or the save fails, so that a lost race, decided again by the base handler, leaves nothing behind. The
 * temporary addresses are read and forgotten: they are in no answer, no fact and no log.
 */
export class ImportListingPhotosCommandHandler extends CommandHandler<ImportListingPhotosCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly files: IListingPhotoFiles,
    private readonly fetcher: IPhotoFetcher,
    private readonly normaliser: IPhotoNormaliser,
    private readonly clock: Clock,
    private readonly site: string,
  ) {
    super();
  }

  /**
   * The files read before the transaction opens (ADR 205), by their source: those new to the listing, named once, while it has room,
   * for a caller who may add photos to it then; none otherwise.
   */
  protected override async ask(
    { payload }: ImportListingPhotosCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<Map<string, IResult<Read>>>> {
    const none = Result.ok(new Map<string, IResult<Read>>());
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return none;
    const named = namedFiles(payload.photos);
    if (named.isFailure()) return none;
    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return none;
    const room = listing.photoRoomFor(await callerOf(listing.organisationId, by.data, this.collaborators));
    if (room.isFailure()) return none;

    const toRead = new Map<string, PhotoImportFile>();
    for (const file of named.data) {
      if (room.data === 0) break;
      if (!listing.photoAlreadyImported({ source: sourceOf(file) }) && !toRead.has(sourceOf(file)))
        toRead.set(sourceOf(file), file);
    }
    const reads = await inParallel([...toRead.values()], PARALLEL_READS, file => this.read(file));
    return Result.ok(new Map([...toRead.keys()].map((source, index) => [source, reads[index]])));
  }

  async execute(event: ImportListingPhotosCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { payload } = event;
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;
    const named = namedFiles(payload.photos);
    if (named.isFailure()) return named;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);
    const room = listing.photoRoomFor(caller);
    if (room.isFailure()) return room;

    // The files read before the transaction: one new to the listing that was not read finds no room, as it would have then.
    const asked = await this.answerOf<Map<string, IResult<Read>>>(event, context);
    if (asked.isFailure()) return asked;
    const readOf = asked.data;
    const reads = [...readOf.values()];

    const results: ImportedFile[] = [];
    const kept: string[] = [];
    let storeMs = 0;
    let bytes = 0;
    for (const file of named.data) {
      const source = sourceOf(file);
      const already = listing.photoAlreadyImported({ source });
      if (already) {
        results.push(imported(file, 'alreadyImported', already));
        continue;
      }
      const read = readOf.get(source);
      if (!read) {
        results.push(rejected(file, new TooManyPhotos(MAX_LISTING_PHOTOS)));
        continue;
      }
      if (read.isFailure()) {
        results.push(rejected(file, read.error));
        continue;
      }
      const sameBytes = listing.photoAlreadyImported({ sha256: read.data.sha256 });
      if (sameBytes) {
        results.push(imported(file, 'alreadyImported', sameBytes));
        continue;
      }

      const started = Math.round(performance.now());
      const key = `listings/${listing._id.value}/${Id.generate().value}`;
      const put = await this.files.put(key, { type: read.data.photo.type, bytes: read.data.photo.bytes });
      storeMs += Math.round(performance.now()) - started;
      if (put.isFailure()) {
        results.push(rejected(file, put.error));
        continue;
      }
      const added = listing.addPhoto(caller, read.data.file, { key, url: put.data.url }, this.clock(), {
        source,
        sha256: read.data.sha256,
      });
      if (added.isFailure()) {
        await this.files.remove(key);
        results.push(rejected(file, added.error));
        continue;
      }
      kept.push(key);
      bytes += read.data.photo.bytes.length;
      results.push(imported(file, 'uploaded', added.data));
    }

    if (kept.length > 0) {
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) {
        // A lost race or a store that failed: nothing of this attempt stays in the bucket before it is decided again.
        await Promise.all(kept.map(key => this.files.remove(key)));
        context.logger?.warn('ImportListingPhotos removed the objects of an attempt that was not saved', {
          traceId: context.traceId,
          listingId: payload.listingId,
          removed: kept.length,
        });
        return saved;
      }
      this.publishDomainEvents(listing, context);
    }

    const count = (status: ImportedFile['status']) => results.filter(each => each.status === status).length;
    const photos = listing.photos;
    const answer: ImportListingPhotosAnswer = {
      listingId: listing._id.value,
      listingStatus: listing.status,
      results,
      summary: {
        requested: results.length,
        uploaded: count('uploaded'),
        alreadyImported: count('alreadyImported'),
        rejected: count('rejected'),
        totalPhotos: photos.length,
        remainingSlots: Math.max(0, MAX_LISTING_PHOTOS - photos.length),
      },
      photos: photos.map(photoAnswer),
      uploadPage: listingPages(this.site, listing._id.value).photos,
    };
    // The import's measures, as a structured line (no metrics platform): never an address, a file's name or its bytes.
    context.logger?.info('ImportListingPhotos', {
      traceId: context.traceId,
      listingId: answer.listingId,
      providers: [...new Set(named.data.map(each => each.provider))],
      ...answer.summary,
      rejectedBy: tally(results),
      bytesKept: bytes,
      readMs: sum(reads, each => each.ms.read),
      processMs: sum(reads, each => each.ms.process),
      storeMs,
    });
    return Result.ok(answer);
  }

  /** One file read, held to the rules of a photo, normalised and hashed: what it is, or why it is not one. */
  private async read(file: PhotoImportFile): Promise<IResult<Read>> {
    const started = Math.round(performance.now());
    const fetched = await this.fetcher.fetch(file.url);
    const readMs = Math.round(performance.now()) - started;
    // A refusal keeps the address in its context; only its name and its message are answered, never the context.
    if (fetched.isFailure()) return fetched;

    const checked = ListingPhotoFile.create(file.name ?? fetched.data.name, fetched.data.bytes);
    if (checked.isFailure()) return checked;
    const normalised = await this.normaliser.normalise({ type: checked.data.type, bytes: fetched.data.bytes });
    if (normalised.isFailure()) return normalised;
    // The file as it is kept: its size is the normalised bytes', and the listing checks it again.
    const kept = ListingPhotoFile.create(checked.data.name, normalised.data.bytes);
    if (kept.isFailure()) return kept;
    const sha256 = createHash('sha256').update(normalised.data.bytes).digest('hex');
    return Result.ok({
      file: kept.data,
      photo: normalised.data,
      sha256,
      ms: { read: readMs, process: Math.round(performance.now()) - started - readMs },
    });
  }
}

/** Where a file comes from: its provider and its id there, which the listing keeps to import it once. */
const sourceOf = (file: PhotoImportFile) => `${file.provider}:${file.fileId}`;

/** The files as given, when there are 1 to 20, each with a provider, an id and an address; refused whole otherwise. */
function namedFiles(photos: unknown): IResult<PhotoImportFile[]> {
  if (!Array.isArray(photos) || photos.length === 0) return Result.fail(new InvalidPhotoImport('no file'));
  if (photos.length > MAX_IMPORTED_FILES) return Result.fail(new InvalidPhotoImport(`${photos.length} files`));
  const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
  for (const photo of photos as Record<string, unknown>[]) {
    if (!photo || !text(photo.provider) || !text(photo.fileId) || typeof photo.url !== 'string') {
      return Result.fail(new InvalidPhotoImport('a file without its provider, its id or its address'));
    }
    if (photo.name !== undefined && typeof photo.name !== 'string')
      return Result.fail(new InvalidPhotoImport('a name that is not text'));
  }
  return Result.ok(photos as PhotoImportFile[]);
}

const imported = (
  file: PhotoImportFile,
  status: 'uploaded' | 'alreadyImported',
  photo: ListingPhoto,
): ImportedFile => ({
  fileId: file.fileId,
  status,
  photoId: photo.id,
  url: photo.url,
});

function rejected(file: PhotoImportFile, error: unknown): ImportedFile {
  const code = Exception.isException(error) ? error.type : 'PhotoStoreUnavailable';
  const message = Exception.isException(error) ? error.message : 'The photo could not be kept; try again';
  return { fileId: file.fileId, status: 'rejected', error: { code, message, action: ACTIONS[code] ?? 'send_again' } };
}

function tally(results: ImportedFile[]): Record<string, number> {
  const by: Record<string, number> = {};
  for (const each of results) if (each.status === 'rejected') by[each.error.code] = (by[each.error.code] ?? 0) + 1;
  return by;
}

function sum(reads: IResult<Read>[], of: (read: Read) => number): number {
  return reads.reduce((total, read) => total + (read.isSuccess() ? of(read.data) : 0), 0);
}

/** Each item run through `work`, `limit` at a time, the answers in the items' order. */
async function inParallel<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const answers: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      answers[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return answers;
}
