import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { ArchiveExperienceCommandEvent } from './ArchiveExperienceCommandEvent';

/** Archives an experience, as its organiser, for good; its occurrences are not cancelled. Its answer is the experience's id. */
export class ArchiveExperienceCommandHandler extends CommandHandler<ArchiveExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ArchiveExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const archived = experience.data.archive(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      this.clock(),
    );
    if (archived.isFailure()) return archived;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: archived.data });
  }
}
