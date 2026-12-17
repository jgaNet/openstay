import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { ExperienceOccurrence } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ExperienceOccurrence';
import { IExperienceOccurrenceRepository } from '@Contexts/Experiences/Domain/ExperienceOccurrence/Ports/IExperienceOccurrenceRepository';

import { ScheduleOccurrencesCommandEvent } from './ScheduleOccurrencesCommandEvent';

/**
 * Schedules occurrences of an experience, as its organiser, while it is not archived (the experience says so: ExperienceIsArchived):
 * the experience is read for its organiser and the time zone of its place,
 * the schedule is expanded and decided by ExperienceOccurrence, and every occurrence it creates is saved in the one transaction — a
 * refusal or a failed save creates none. Its answer is the ids of the occurrences, the first to start first.
 */
export class ScheduleOccurrencesCommandHandler extends CommandHandler<ScheduleOccurrencesCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly occurrences: IExperienceOccurrenceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ScheduleOccurrencesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const actor = await actorIn(experience.data.organiser.organisationId, by.data, this.organisers);
    const changeable = experience.data.occurrencesChangeableBy(actor);
    if (changeable.isFailure()) return changeable;

    const scheduled = ExperienceOccurrence.schedule({
      experience: {
        id: payload.experienceId,
        organiser: experience.data.organiser,
        timeZone: experience.data.timeZone,
      },
      by: actor,
      request: {
        start: payload.start,
        end: payload.end,
        capacity: payload.capacity,
        repeatWeeklyUntil: payload.repeatWeeklyUntil,
      },
      now: this.clock(),
    });
    if (scheduled.isFailure()) return scheduled;

    for (const occurrence of scheduled.data) {
      const saved = await this.occurrences.save(occurrence);
      if (saved.isFailure()) return saved;
    }

    scheduled.data.forEach(occurrence => this.publishDomainEvents(occurrence, context));
    return Result.ok({ ids: scheduled.data.map(occurrence => occurrence._id.value) });
  }
}
