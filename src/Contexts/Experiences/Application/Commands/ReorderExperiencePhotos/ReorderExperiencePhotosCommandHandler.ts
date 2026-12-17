import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { photoViewOf } from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { ReorderExperiencePhotosCommandEvent } from './ReorderExperiencePhotosCommandEvent';

/**
 * Its organiser puts the photos of an experience in a new order, the first the cover: the experience refuses an order that is not its
 * photos, each once. The answer is the photos in their new order.
 */
export class ReorderExperiencePhotosCommandHandler extends CommandHandler<ReorderExperiencePhotosCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ReorderExperiencePhotosCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const reordered = experience.data.reorderPhotos(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      payload.photoIds,
      this.clock(),
    );
    if (reordered.isFailure()) return reordered;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ photos: experience.data.photos.map(photoViewOf) });
  }
}
