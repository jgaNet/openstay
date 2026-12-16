import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { PublishExperienceCommandEvent } from './PublishExperienceCommandEvent';

/**
 * Publishes a draft experience, as its organiser, once its checklist is complete and the caller accepted the terms in force, as
 * Accounts says it now (request 98). Its answer is the experience's id.
 */
export class PublishExperienceCommandHandler extends CommandHandler<PublishExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PublishExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const published = experience.data.publish(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      await this.organisers.termsOf(by.data.value),
      this.clock(),
    );
    if (published.isFailure()) return published;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: published.data });
  }
}
