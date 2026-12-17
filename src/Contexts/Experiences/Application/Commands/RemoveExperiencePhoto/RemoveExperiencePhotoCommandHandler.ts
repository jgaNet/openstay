import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { photoViewOf } from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { RemoveExperiencePhotoCommandEvent } from './RemoveExperiencePhotoCommandEvent';

/**
 * Its organiser removes a photo from an experience. The experience records the fact with the object's key; the object itself is
 * removed from the store by the reaction, once the fact is durable (ExperiencePhotoRemovedHandler). The answer is the photos left, in
 * order.
 */
export class RemoveExperiencePhotoCommandHandler extends CommandHandler<RemoveExperiencePhotoCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RemoveExperiencePhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const removed = experience.data.removePhoto(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      payload.photoId,
      this.clock(),
    );
    if (removed.isFailure()) return removed;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ photos: experience.data.photos.map(photoViewOf) });
  }
}
