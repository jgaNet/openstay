import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { digestNow, experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { PublishExperienceCommandEvent } from './PublishExperienceCommandEvent';

/**
 * Publishes a draft experience, as its organiser, once its checklist is complete and the caller accepted the terms in force, as
 * Accounts says it now (request 98). Its answer is the experience's id. A publication asked for with an approval (ADR 100) uses it
 * before its transaction, for the experience as it is now (its digest): one changed since is a mismatch; a publication the command
 * then refuses gives it back, and the approval is settled with the outcome (ADR 119).
 */
export class PublishExperienceCommandHandler extends CommandHandler<PublishExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<PublishExperienceCommandEvent>,
  ): Promise<IOperation<PublishExperienceCommandEvent>> {
    const { experienceId } = operation.event.payload;
    return runOnApproval(
      operation,
      this.approvals,
      'PublishExperience',
      { id: experienceId, arguments: {} },
      async () => digestNow(this.experiences, experienceId),
      this.clock(),
      each => super.handle(each),
    );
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
