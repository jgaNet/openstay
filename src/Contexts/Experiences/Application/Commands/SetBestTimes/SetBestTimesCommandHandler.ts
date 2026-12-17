import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkBestTimes } from '@Contexts/Experiences/Domain/Experience/OpeningHoursRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { SetBestTimesCommandEvent } from './SetBestTimesCommandEvent';

/** Sets, replaces or clears the best times to visit an experience, as its organiser. Its answer is the experience's id. */
export class SetBestTimesCommandHandler extends CommandHandler<SetBestTimesCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetBestTimesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const times = checkBestTimes(payload.times);
    if (times.isFailure()) return times;

    const set = experience.data.setBestTimes(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      times.data,
      this.clock(),
    );
    if (set.isFailure()) return set;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: set.data });
  }
}
