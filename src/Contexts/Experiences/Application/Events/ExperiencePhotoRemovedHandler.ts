import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { ExperiencePhotoRemovedEvent } from '@Contexts/Experiences/Domain/Experience/ExperienceEvents';

/**
 * Removes the object of a photo from the store once the experience's fact is durable (the experience-catalog storm, as a listing's):
 * the reaction runs after the commit, at least once, so an object already gone is no failure; a store that refuses, or none
 * configured, fails the reaction, which is recorded on the operation and waits — the experience no longer shows the photo either way.
 */
export class ExperiencePhotoRemovedHandler extends EventHandler<ExperiencePhotoRemovedEvent> {
  constructor(private readonly files: IExperiencePhotoFiles) {
    super();
  }

  async execute(event: ExperiencePhotoRemovedEvent, _context: ExecutionContext): Promise<IResult<unknown>> {
    return this.files.remove(event.payload.key);
  }
}
