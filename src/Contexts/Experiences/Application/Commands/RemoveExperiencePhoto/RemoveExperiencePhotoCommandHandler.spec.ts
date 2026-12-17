import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { ExperiencePhotoFile } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { ReorderExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandEvent';
import { ReorderExperiencePhotosCommandHandler } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandHandler';

import { RemoveExperiencePhotoCommandEvent } from './RemoveExperiencePhotoCommandEvent';
import { RemoveExperiencePhotoCommandHandler } from './RemoveExperiencePhotoCommandHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function setUp() {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async () => null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const alice = { id: new Id('alice'), permission: null };
  const experience = Experience.draft({ by: alice, organisationId: null, at: NOW }).data!;
  const file = ExperiencePhotoFile.create('a.jpg', JPEG).data!;
  const ids = [1, 2, 3].map(
    n => experience.addPhoto(alice, file, { key: `experiences/e/${n}`, url: `https://photos.test/${n}` }, NOW).data!.id,
  );
  await experiences.save(experience);
  const id = experience._id.value;
  const reorder = new ReorderExperiencePhotosCommandHandler(experiences, organisers, () => NOW);
  const remove = new RemoveExperiencePhotoCommandHandler(experiences, organisers, () => NOW);
  return {
    ids,
    experiences,
    id,
    reorder: (by: string, photoIds: string[]) =>
      reorder.execute(ReorderExperiencePhotosCommandEvent.set({ experienceId: id, photoIds }), context(by)),
    remove: (by: string, photoId: string) =>
      remove.execute(RemoveExperiencePhotoCommandEvent.set({ experienceId: id, photoId }), context(by)),
  };
}

const ids = (photos: unknown) => (photos as { photos: { id: string }[] }).photos.map(photo => photo.id);

describe('RemoveExperiencePhotoCommandHandler (the experience-catalog storm)', () => {
  it('removes a photo and answers the photos left; a photo it does not have is PhotoNotFound', async () => {
    const h = await setUp();
    const [a, b, c] = h.ids;
    expect(ids((await h.remove('alice', b)).data)).toEqual([a, c]);
    expect(typeOf((await h.remove('alice', b)).error)).toBe('PhotoNotFound');
    expect(typeOf((await h.remove('bob', a)).error)).toBe('NotAnExperienceOrganiser');
    expect(h.experiences.kept.get(h.id)!.photos.map(photo => photo.id)).toEqual([a, c]);
  });
});
