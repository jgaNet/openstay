import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkPlace } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { LocateExperienceCommandEvent } from './LocateExperienceCommandEvent';

/** Places an experience on the map, as its organiser. Its answer is the experience's id. */
export class LocateExperienceCommandHandler extends CommandHandler<LocateExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LocateExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const place = checkPlace(payload);
    if (place.isFailure()) return place;

    const located = experience.data.locate(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      place.data,
      this.clock(),
    );
    if (located.isFailure()) return located;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: located.data });
  }
}
