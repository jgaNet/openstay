import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import {
  IExperiencePhotoNormaliser,
  NormalisedExperiencePhoto,
} from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { InvalidPhotoContent } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';
import { ExperiencePhotoType } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { InMemoryExperiencePhotoFiles } from '@Contexts/Experiences/Infrastructure/InMemoryExperiencePhotoFiles';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { AddExperiencePhotoCommandEvent } from './AddExperiencePhotoCommandEvent';
import { AddExperiencePhotoCommandHandler } from './AddExperiencePhotoCommandHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const clock = () => NOW;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]);
const WITH_EXIF = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x0e, 0x0e, 0x0e, 0x0e]);
const BROKEN = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xde, 0xad]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** A JPEG with metadata (its fourth byte E1) comes back stripped, four bytes shorter; BROKEN does not decode. */
class FakeNormaliser implements IExperiencePhotoNormaliser {
  calls = 0;
  async normalise(file: { type: ExperiencePhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedExperiencePhoto>> {
    this.calls++;
    if (file.bytes[4] === 0xde) return Result.fail(new InvalidPhotoContent());
    const bytes = file.bytes[3] === 0xe1 ? file.bytes.subarray(0, file.bytes.length - 4) : file.bytes;
    return Result.ok({ bytes, type: file.type, width: 400, height: 300 });
  }
}

async function setUp(extra: Record<string, Permission> = {}) {
  const permissions: Record<string, Permission> = { alice: 'owner', ...extra };
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const experience = Experience.draft({
    by: { id: new Id('alice'), permission: 'owner' },
    organisationId: 'org-1',
    at: NOW,
  }).data!;
  await experiences.save(experience);
  const files = new InMemoryExperiencePhotoFiles();
  const normaliser = new FakeNormaliser();
  const handler = new AddExperiencePhotoCommandHandler(experiences, organisers, files, normaliser, clock);
  const add = (by: string | undefined, bytes: Uint8Array, name = 'photo.jpg') =>
    handler.execute(
      AddExperiencePhotoCommandEvent.set({ experienceId: experience._id.value, name, bytes }),
      context(by),
    );
  return { id: experience._id.value, experiences, files, normaliser, add };
}

describe('AddExperiencePhotoCommandHandler (the experience-catalog storm)', () => {
  it('keeps the normalised bytes under the experiences’ prefix and answers the photo as it is read', async () => {
    const h = await setUp({ m: 'manager' });
    const added = await h.add('m', WITH_EXIF);
    expect(added.data).toEqual({
      id: expect.any(String),
      url: expect.stringMatching(new RegExp(`^https://photos.test/experiences/${h.id}/`)),
      type: 'image/jpeg',
      size: 4,
      addedAt: NOW.toISOString(),
    });
    const [key] = [...h.files.kept.keys()];
    expect(key).toMatch(new RegExp(`^experiences/${h.id}/`));
    expect(h.files.kept.get(key)!.bytes).toEqual(WITH_EXIF.subarray(0, 4));
    expect(h.experiences.kept.get(h.id)!.photos).toEqual([expect.objectContaining({ key, size: 4 })]);
  });

  it('refuses a stranger and a viewer before anything is read or kept (NotAnExperienceOrganiser), and nobody signed in', async () => {
    const h = await setUp({ v: 'viewer' });
    expect(typeOf((await h.add('stranger', JPEG)).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf((await h.add('v', JPEG)).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf((await h.add(undefined, JPEG)).error)).toBe('NotAllowed');
    expect(h.normaliser.calls).toBe(0);
    expect(h.files.kept.size).toBe(0);
  });

  it('refuses each file by its rule, keeping nothing: not a photo, not decodable, no name; and the twenty-first', async () => {
    const h = await setUp();
    expect(typeOf((await h.add('alice', PDF)).error)).toBe('UnsupportedPhotoType');
    expect(typeOf((await h.add('alice', BROKEN)).error)).toBe('InvalidPhotoContent');
    expect(typeOf((await h.add('alice', new Uint8Array(0))).error)).toBe('InvalidPhotoSize');
    expect(typeOf((await h.add('alice', JPEG, '')).error)).toBe('InvalidPhotoName');
    expect(h.files.kept.size).toBe(0);

    for (let n = 1; n <= 20; n++) expect((await h.add('alice', JPEG)).isSuccess()).toBe(true);
    const calls = h.normaliser.calls;
    expect(typeOf((await h.add('alice', JPEG)).error)).toBe('TooManyPhotos');
    expect(h.normaliser.calls).toBe(calls);
    expect(h.files.kept.size).toBe(20);
  });

  it('passes on the store’s refusal, and removes the object again when the save fails', async () => {
    const h = await setUp();
    h.files.down = true;
    expect(typeOf((await h.add('alice', JPEG)).error)).toBe('PhotoStoreUnavailable');
    h.files.down = false;

    h.experiences.save = async () =>
      Result.fail(new ConcurrencyConflictException('Experiences', 'Changed since it was read', {}));
    expect(typeOf((await h.add('alice', JPEG)).error)).toBe('ConcurrencyConflict');
    expect(h.files.kept.size).toBe(0);
    expect(h.files.removed).toHaveLength(1);
  });
});
