import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import {
  IExperiencePhotoNormaliser,
  NormalisedExperiencePhoto,
} from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { PhotoUnreachable, PhotoUrlNotAllowed } from '@Contexts/Experiences/Application/PhotoExceptions';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { InvalidPhotoContent } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';
import { ExperiencePhotoFile, ExperiencePhotoType } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { InMemoryExperiencePhotoFiles } from '@Contexts/Experiences/Infrastructure/InMemoryExperiencePhotoFiles';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { ExperiencePhotoImportFile, ImportExperiencePhotosCommandEvent } from './ImportExperiencePhotosCommandEvent';
import {
  ImportExperiencePhotosAnswer,
  ImportExperiencePhotosCommandHandler,
} from './ImportExperiencePhotosCommandHandler';

/**
 * The import of the files an assistant passes into an experience, against fakes (as a listing's, the import-listing-photos storm): who
 * acts is decided before a byte is read; each file is answered on its own, in order; a file already imported, by its source or its
 * bytes, adds nothing; a save that loses a race leaves no object behind; no answer carries a temporary address.
 */
const NOW = new Date('2026-12-17T10:00:00.000Z');
const jpeg = (seed: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seed, seed]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const BROKEN = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xde, 0xad]);
const SECRET = 'sig=temporary-secret';
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

class FakeNetwork implements IExperiencePhotoFetcher {
  fetched: string[] = [];
  constructor(private readonly files: Record<string, Uint8Array | 'private' | 'gone'>) {}
  async fetch(url: string): Promise<IResult<{ bytes: Uint8Array; name: string }>> {
    this.fetched.push(url);
    const file = this.files[url];
    if (file === 'private') return Result.fail(new PhotoUrlNotAllowed(url, 'a private host'));
    if (file === undefined || file === 'gone') return Result.fail(new PhotoUnreachable(url, 'answered 404'));
    return Result.ok({ bytes: file, name: 'download' });
  }
}

class FakeNormaliser implements IExperiencePhotoNormaliser {
  async normalise({
    type,
    bytes,
  }: {
    type: ExperiencePhotoType;
    bytes: Uint8Array;
  }): Promise<IResult<NormalisedExperiencePhoto>> {
    if (bytes[4] === 0xde) return Result.fail(new InvalidPhotoContent());
    return Result.ok({ bytes, type, width: 4000, height: 3000 });
  }
}

const at = (name: string) => `https://files.example/${name}?${SECRET}`;
const fileOf = (fileId: string, name = fileId): ExperiencePhotoImportFile => ({
  provider: 'chatgpt',
  fileId,
  url: at(name),
});

async function setUp(files: Record<string, Uint8Array | 'private' | 'gone'>, photosAlready = 0) {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async () => null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const alice = { id: new Id('alice'), permission: null };
  const experience = Experience.draft({ by: alice, organisationId: null, at: NOW }).data!;
  const file = ExperiencePhotoFile.create('a.jpg', jpeg(0)).data!;
  for (let n = 0; n < photosAlready; n++)
    experience.addPhoto(alice, file, { key: `experiences/x/${n}`, url: `https://photos.test/${n}` }, NOW);
  await experiences.save(experience);
  const store = new InMemoryExperiencePhotoFiles();
  const network = new FakeNetwork(files);
  const handler = new ImportExperiencePhotosCommandHandler(
    experiences,
    organisers,
    store,
    network,
    new FakeNormaliser(),
    () => NOW,
  );
  const run = async (photos: unknown, by = 'alice') =>
    handler.execute(
      ImportExperiencePhotosCommandEvent.set({
        experienceId: experience._id.value,
        photos: photos as ExperiencePhotoImportFile[],
      }),
      context(by),
    );
  return { id: experience._id.value, experiences, store, network, run };
}

describe('ImportExperiencePhotosCommandHandler (the experience-catalog storm)', () => {
  it('answers each file on its own, in order, adds the valid ones in that order, and a retry adds nothing', async () => {
    const h = await setUp({
      [at('a')]: jpeg(1),
      [at('pdf')]: PDF,
      [at('broken')]: BROKEN,
      [at('private')]: 'private',
      [at('b')]: jpeg(2),
    });
    const files = [fileOf('a'), fileOf('pdf'), fileOf('broken'), fileOf('private'), fileOf('b')];
    const answer = (await h.run(files)).data as ImportExperiencePhotosAnswer;

    expect(
      answer.results.map(each => [each.fileId, each.status === 'rejected' ? each.error.code : each.status]),
    ).toEqual([
      ['a', 'uploaded'],
      ['pdf', 'UnsupportedPhotoType'],
      ['broken', 'InvalidPhotoContent'],
      ['private', 'PhotoUrlNotAllowed'],
      ['b', 'uploaded'],
    ]);
    expect(answer.summary).toEqual({
      requested: 5,
      uploaded: 2,
      alreadyImported: 0,
      rejected: 3,
      totalPhotos: 2,
      remainingSlots: 18,
    });
    expect(answer.photos.map(photo => photo.id)).toEqual(
      answer.results.filter(each => each.status === 'uploaded').map(each => (each as { photoId: string }).photoId),
    );
    expect(JSON.stringify(answer)).not.toContain(SECRET);

    // The same files again: the two kept are already imported by their source, read no more; the others are answered again.
    h.network.fetched = [];
    const again = (await h.run(files)).data as ImportExperiencePhotosAnswer;
    expect(again.summary).toMatchObject({ uploaded: 0, alreadyImported: 2, rejected: 3, totalPhotos: 2 });
    expect(h.network.fetched).not.toContain(at('a'));
    expect(h.store.kept.size).toBe(2);
  });

  it('answers alreadyImported a new file whose bytes are a photo of the experience already', async () => {
    const h = await setUp({ [at('a')]: jpeg(1), [at('copy')]: jpeg(1) });
    await h.run([fileOf('a')]);
    const answer = (await h.run([fileOf('copy')])).data as ImportExperiencePhotosAnswer;
    expect(answer.results).toEqual([
      { fileId: 'copy', status: 'alreadyImported', photoId: answer.photos[0].id, url: answer.photos[0].url },
    ]);
    expect(h.store.kept.size).toBe(1);
  });

  it('answers TooManyPhotos for each file past the twentieth, without reading one once there is no room', async () => {
    const h = await setUp({ [at('a')]: jpeg(1), [at('b')]: jpeg(2) }, 19);
    const answer = (await h.run([fileOf('a'), fileOf('b')])).data as ImportExperiencePhotosAnswer;
    expect(answer.results.map(each => (each.status === 'rejected' ? each.error : each.status))).toEqual([
      'uploaded',
      expect.objectContaining({ code: 'TooManyPhotos', action: 'remove_photos' }),
    ]);
    h.network.fetched = [];
    const full = (await h.run([fileOf('c')])).data as ImportExperiencePhotosAnswer;
    expect(full.results[0]).toMatchObject({ status: 'rejected', error: { code: 'TooManyPhotos' } });
    expect(h.network.fetched).toEqual([]);
  });

  it('refuses the whole import only when it cannot start: a stranger before any fetch, no file, more than twenty, a file without its id', async () => {
    const h = await setUp({ [at('a')]: jpeg(1) });
    expect(typeOf((await h.run([fileOf('a')], 'bob')).error)).toBe('NotAnExperienceOrganiser');
    expect(h.network.fetched).toEqual([]);
    expect(typeOf((await h.run([])).error)).toBe('InvalidPhotoImport');
    expect(typeOf((await h.run(Array.from({ length: 21 }, (_, n) => fileOf(`f${n}`)))).error)).toBe(
      'InvalidPhotoImport',
    );
    expect(typeOf((await h.run([{ provider: 'chatgpt', url: at('a') }])).error)).toBe('InvalidPhotoImport');
    expect(h.store.kept.size).toBe(0);
  });

  it('removes every object an attempt kept when its save loses a race', async () => {
    const h = await setUp({ [at('a')]: jpeg(1), [at('b')]: jpeg(2) });
    h.experiences.save = async () =>
      Result.fail(new ConcurrencyConflictException('Experiences', 'Changed since it was read', {}));
    expect(typeOf((await h.run([fileOf('a'), fileOf('b')])).error)).toBe('ConcurrencyConflict');
    expect(h.store.kept.size).toBe(0);
    expect(h.store.removed).toHaveLength(2);
  });
});
