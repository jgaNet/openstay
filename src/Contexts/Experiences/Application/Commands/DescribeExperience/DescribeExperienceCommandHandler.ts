import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkDescription } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { DescribeExperienceCommandEvent } from './DescribeExperienceCommandEvent';

/** Describes an experience, as its organiser. Its answer is the experience's id. */
export class DescribeExperienceCommandHandler extends CommandHandler<DescribeExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DescribeExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const description = checkDescription(payload);
    if (description.isFailure()) return description;

    const described = experience.data.describe(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      description.data,
      this.clock(),
    );
    if (described.isFailure()) return described;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: described.data });
  }
}
