import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkAccess } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { SetExperienceAccessCommandEvent } from './SetExperienceAccessCommandEvent';

/** Sets how a person attends an experience, as its organiser. Its answer is the experience's id. */
export class SetExperienceAccessCommandHandler extends CommandHandler<SetExperienceAccessCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetExperienceAccessCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const access = checkAccess(payload);
    if (access.isFailure()) return access;

    const set = experience.data.setAccess(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      access.data,
      this.clock(),
    );
    if (set.isFailure()) return set;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: set.data });
  }
}
