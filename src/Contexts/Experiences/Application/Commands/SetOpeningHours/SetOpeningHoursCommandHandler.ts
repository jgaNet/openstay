import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkOpeningHours } from '@Contexts/Experiences/Domain/Experience/OpeningHoursRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { SetOpeningHoursCommandEvent } from './SetOpeningHoursCommandEvent';

/** Sets, replaces or clears when an experience is open, as its organiser. Its answer is the experience's id. */
export class SetOpeningHoursCommandHandler extends CommandHandler<SetOpeningHoursCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetOpeningHoursCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const hours = checkOpeningHours({ week: payload.week, closedDates: payload.closedDates });
    if (hours.isFailure()) return hours;

    const set = experience.data.setOpeningHours(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      hours.data,
      this.clock(),
    );
    if (set.isFailure()) return set;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: set.data });
  }
}
