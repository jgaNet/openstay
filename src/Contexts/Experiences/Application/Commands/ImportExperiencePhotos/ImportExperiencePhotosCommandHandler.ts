import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Exception, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { ReadPhoto, keepPhoto, readPhoto } from '@Contexts/Experiences/Application/ExperiencePhotos';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { IExperiencePhotoNormaliser } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { ExperiencePhoto, MAX_EXPERIENCE_PHOTOS } from '@Contexts/Experiences/Domain/Experience/ExperiencePhoto';
import { InvalidPhotoImport, TooManyPhotos } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { ExperiencePhotoView, photoViewOf } from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { ExperiencePhotoImportFile, ImportExperiencePhotosCommandEvent } from './ImportExperiencePhotosCommandEvent';

/** The most files an import names, and the most it reads at once. */
export const MAX_IMPORTED_FILES = MAX_EXPERIENCE_PHOTOS;
const PARALLEL_READS = 4;

/** What the organiser can do about a file the import rejected: what an assistant tells them. */
export type ImportAction = 'retry' | 'send_again' | 'choose_another_file' | 'remove_photos';

export type ImportedFile =
  | { fileId: string; status: 'uploaded' | 'alreadyImported'; photoId: string; url: string }
  | { fileId: string; status: 'rejected'; error: { code: string; message: string; action: ImportAction } };

export interface ImportExperiencePhotosAnswer {
  experienceId: string;
  results: ImportedFile[];
  summary: {
    requested: number;
    uploaded: number;
    alreadyImported: number;
    rejected: number;
    totalPhotos: number;
    remainingSlots: number;
  };
  photos: ExperiencePhotoView[];
}

/**
 * What each refusal of a file asks of the organiser; a refusal not named here is one to send again. With no upload link for an
 * experience yet, an address Akoste may not read asks for the file to be sent again, as a file the assistant passes.
 */
const ACTIONS: Record<string, ImportAction> = {
  UnsupportedPhotoType: 'choose_another_file',
  InvalidPhotoSize: 'choose_another_file',
  InvalidPhotoName: 'choose_another_file',
  InvalidPhotoDimensions: 'choose_another_file',
  InvalidPhotoContent: 'choose_another_file',
  PhotoUrlNotAllowed: 'send_again',
  PhotoUnreachable: 'send_again',
  TooManyPhotos: 'remove_photos',
  PhotoStoreUnavailable: 'retry',
  PhotosNotConfigured: 'retry',
};

/**
 * Its organiser imports files an assistant passes into an experience (the experience-catalog storm: as a listing's import, the
 * import-listing-photos storm). Who acts is decided before a byte is read; each file new to the experience is then read through the
 * guarded port, held to the rules of a photo, normalised, kept, and added in the order given by the experience's one behaviour,
 * `addPhoto`, with its source and its hash. A file already on the experience — by its source, or by its bytes once normalised — adds
 * nothing and is answered alreadyImported. Each file is answered on its own; the import is refused whole only when it cannot start
 * (not signed in, no such experience, not its organiser side, no file or more than twenty). Every object an attempt kept is removed
 * again if the experience refuses it or the save fails, so that a lost race, decided again by the base handler, leaves nothing behind.
 * The temporary addresses are read and forgotten: they are in no answer and no fact.
 */
export class ImportExperiencePhotosCommandHandler extends CommandHandler<ImportExperiencePhotosCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly files: IExperiencePhotoFiles,
    private readonly fetcher: IExperiencePhotoFetcher,
    private readonly normaliser: IExperiencePhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ImportExperiencePhotosCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;
    const named = namedFiles(payload.photos);
    if (named.isFailure()) return named;

    const loaded = await experienceOf(this.experiences, payload.experienceId);
    if (loaded.isFailure()) return loaded;
    const experience = loaded.data;
    const actor = await actorIn(experience.organiser.organisationId, by.data, this.organisers);
    const room = experience.photoRoomFor(actor);
    if (room.isFailure()) return room;

    // The files to read: new to the experience by their source, named once, and only while the experience has room.
    const sourceOf = (file: ExperiencePhotoImportFile) => `${file.provider}:${file.fileId}`;
    const toRead = new Map<string, ExperiencePhotoImportFile>();
    for (const file of named.data) {
      if (room.data === 0) break;
      if (!experience.photoAlreadyImported({ source: sourceOf(file) }) && !toRead.has(sourceOf(file)))
        toRead.set(sourceOf(file), file);
    }
    const reads = await inParallel([...toRead.values()], PARALLEL_READS, file => this.read(file));
    const readOf = new Map([...toRead.keys()].map((source, index) => [source, reads[index]]));

    const results: ImportedFile[] = [];
    const kept: string[] = [];
    for (const file of named.data) {
      const source = sourceOf(file);
      const already = experience.photoAlreadyImported({ source });
      if (already) {
        results.push(imported(file, 'alreadyImported', already));
        continue;
      }
      const read = readOf.get(source);
      if (!read) {
        results.push(rejected(file, new TooManyPhotos(MAX_EXPERIENCE_PHOTOS)));
        continue;
      }
      if (read.isFailure()) {
        results.push(rejected(file, read.error));
        continue;
      }
      const sameBytes = experience.photoAlreadyImported({ sha256: read.data.sha256 });
      if (sameBytes) {
        results.push(imported(file, 'alreadyImported', sameBytes));
        continue;
      }
      const object = await keepPhoto(experience._id.value, read.data, this.files);
      if (object.isFailure()) {
        results.push(rejected(file, object.error));
        continue;
      }
      const added = experience.addPhoto(actor, read.data.file, object.data, this.clock(), {
        source,
        sha256: read.data.sha256,
      });
      if (added.isFailure()) {
        await this.files.remove(object.data.key);
        results.push(rejected(file, added.error));
        continue;
      }
      kept.push(object.data.key);
      results.push(imported(file, 'uploaded', added.data));
    }

    if (kept.length > 0) {
      const saved = await this.experiences.save(experience);
      if (saved.isFailure()) {
        // A lost race or a store that failed: nothing of this attempt stays in the bucket before it is decided again.
        await Promise.all(kept.map(key => this.files.remove(key)));
        return saved;
      }
      this.publishDomainEvents(experience, context);
    }

    const count = (status: ImportedFile['status']) => results.filter(each => each.status === status).length;
    const photos = experience.photos;
    const answer: ImportExperiencePhotosAnswer = {
      experienceId: experience._id.value,
      results,
      summary: {
        requested: results.length,
        uploaded: count('uploaded'),
        alreadyImported: count('alreadyImported'),
        rejected: count('rejected'),
        totalPhotos: photos.length,
        remainingSlots: Math.max(0, MAX_EXPERIENCE_PHOTOS - photos.length),
      },
      photos: photos.map(photoViewOf),
    };
    return Result.ok(answer);
  }

  /** One file read, held to the rules of a photo, normalised and hashed: what it is, or why it is not one. */
  private async read(file: ExperiencePhotoImportFile): Promise<IResult<ReadPhoto>> {
    const fetched = await this.fetcher.fetch(file.url);
    // A refusal keeps the address in its context; only its name and its message are answered, never the context.
    if (fetched.isFailure()) return fetched;
    return readPhoto(file.name ?? fetched.data.name, fetched.data.bytes, this.normaliser);
  }
}

/** The files as given, when there are 1 to 20, each with a provider, an id and an address; refused whole otherwise. */
function namedFiles(photos: unknown): IResult<ExperiencePhotoImportFile[]> {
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
  return Result.ok(photos as ExperiencePhotoImportFile[]);
}

const imported = (
  file: ExperiencePhotoImportFile,
  status: 'uploaded' | 'alreadyImported',
  photo: ExperiencePhoto,
): ImportedFile => ({ fileId: file.fileId, status, photoId: photo.id, url: photo.url });

function rejected(file: ExperiencePhotoImportFile, error: unknown): ImportedFile {
  const code = Exception.isException(error) ? error.type : 'PhotoStoreUnavailable';
  const message = Exception.isException(error) ? error.message : 'The photo could not be kept; try again';
  return { fileId: file.fileId, status: 'rejected', error: { code, message, action: ACTIONS[code] ?? 'send_again' } };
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
