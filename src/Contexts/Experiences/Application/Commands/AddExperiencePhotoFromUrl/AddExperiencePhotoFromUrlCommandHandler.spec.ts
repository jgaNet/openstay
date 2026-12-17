import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import {
  IExperiencePhotoNormaliser,
  NormalisedExperiencePhoto,
} from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { PhotoUnreachable, PhotoUrlNotAllowed } from '@Contexts/Experiences/Application/PhotoExceptions';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { ExperiencePhotoType } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { InMemoryExperiencePhotoFiles } from '@Contexts/Experiences/Infrastructure/InMemoryExperiencePhotoFiles';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { AddExperiencePhotoFromUrlCommandEvent } from './AddExperiencePhotoFromUrlCommandEvent';
import { AddExperiencePhotoFromUrlCommandHandler } from './AddExperiencePhotoFromUrlCommandHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** The addresses the guarded fetch answers: an image, a PDF, a private host, a missing one. */
class FakeFetcher implements IExperiencePhotoFetcher {
  fetched: string[] = [];
  async fetch(url: string): Promise<IResult<{ bytes: Uint8Array; name: string }>> {
    this.fetched.push(url);
    if (url.endsWith('/view.png')) return Result.ok({ bytes: PNG, name: 'view.png' });
    if (url.endsWith('/notes.pdf')) return Result.ok({ bytes: PDF, name: 'notes.pdf' });
    if (url.includes('intranet')) return Result.fail(new PhotoUrlNotAllowed(url, 'a private host'));
    return Result.fail(new PhotoUnreachable(url, 'the address answered 404'));
  }
}

class SameNormaliser implements IExperiencePhotoNormaliser {
  async normalise(file: { type: ExperiencePhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedExperiencePhoto>> {
    return Result.ok({ bytes: file.bytes, type: file.type, width: 10, height: 10 });
  }
}

async function setUp() {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async () => null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const experience = Experience.draft({
    by: { id: new Id('alice'), permission: null },
    organisationId: null,
    at: NOW,
  }).data!;
  await experiences.save(experience);
  const files = new InMemoryExperiencePhotoFiles();
  const fetcher = new FakeFetcher();
  const handler = new AddExperiencePhotoFromUrlCommandHandler(
    experiences,
    organisers,
    files,
    fetcher,
    new SameNormaliser(),
    () => NOW,
  );
  const add = (by: string, url: string) =>
    handler.execute(
      AddExperiencePhotoFromUrlCommandEvent.set({ experienceId: experience._id.value, url }),
      context(by),
    );
  return { id: experience._id.value, experiences, files, fetcher, add };
}

describe('AddExperiencePhotoFromUrlCommandHandler (the experience-catalog storm)', () => {
  it('fetches what the address holds and adds it as the site’s bytes', async () => {
    const h = await setUp();
    const added = await h.add('alice', 'https://img.example/view.png');
    expect(added.data).toMatchObject({ type: 'image/png', size: PNG.length, addedAt: NOW.toISOString() });
    expect(h.experiences.kept.get(h.id)!.photos).toHaveLength(1);
  });

  it('refuses a stranger before the address is fetched (NotAnExperienceOrganiser)', async () => {
    const h = await setUp();
    expect(typeOf((await h.add('bob', 'https://img.example/view.png')).error)).toBe('NotAnExperienceOrganiser');
    expect(h.fetcher.fetched).toEqual([]);
    expect(h.files.kept.size).toBe(0);
  });

  it('refuses by name an address it may not fetch, one it cannot reach, and one that holds no photo', async () => {
    const h = await setUp();
    expect(typeOf((await h.add('alice', 'https://intranet.example/a.jpg')).error)).toBe('PhotoUrlNotAllowed');
    expect(typeOf((await h.add('alice', 'https://img.example/missing.jpg')).error)).toBe('PhotoUnreachable');
    expect(typeOf((await h.add('alice', 'https://img.example/notes.pdf')).error)).toBe('UnsupportedPhotoType');
    expect(h.files.kept.size).toBe(0);
    expect(h.experiences.kept.get(h.id)!.photos).toEqual([]);
  });
});
