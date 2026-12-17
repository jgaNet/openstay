import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { PhotosNotConfigured } from '@Contexts/Experiences/Application/PhotoExceptions';
import { ExperiencePhotoRemovedEvent } from '@Contexts/Experiences/Domain/Experience/ExperienceEvents';
import { InMemoryExperiencePhotoFiles } from '@Contexts/Experiences/Infrastructure/InMemoryExperiencePhotoFiles';

import { ExperiencePhotoRemovedHandler } from './ExperiencePhotoRemovedHandler';

const context = {} as ExecutionContext;
const removed = ExperiencePhotoRemovedEvent.set({
  experienceId: 'e-1',
  photoId: 'p-1',
  key: 'experiences/e-1/p-1',
  by: 'alice',
  at: '2026-12-17T10:00:00.000Z',
});

describe('ExperiencePhotoRemovedHandler (the experience-catalog storm)', () => {
  it('removes the object of the photo from the store; one already gone is no failure', async () => {
    const files = new InMemoryExperiencePhotoFiles();
    await files.put('experiences/e-1/p-1', { type: 'image/jpeg', bytes: new Uint8Array([1]) });
    const handler = new ExperiencePhotoRemovedHandler(files);

    expect((await handler.execute(removed, context)).isSuccess()).toBe(true);
    expect(files.kept.size).toBe(0);
    expect((await handler.execute(removed, context)).isSuccess()).toBe(true);
    expect(files.removed).toEqual(['experiences/e-1/p-1', 'experiences/e-1/p-1']);
  });

  it('fails, and so waits, when no store is configured', async () => {
    const none: IExperiencePhotoFiles = {
      put: async () => Result.fail(new PhotosNotConfigured()),
      remove: async (): Promise<IResult<undefined>> => Result.fail(new PhotosNotConfigured()),
    };
    const refused = await new ExperiencePhotoRemovedHandler(none).execute(removed, context);
    expect((refused.error as { type: string }).type).toBe('PhotosNotConfigured');
  });
});
