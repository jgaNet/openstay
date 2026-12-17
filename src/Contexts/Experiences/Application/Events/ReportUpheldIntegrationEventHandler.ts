import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

/**
 * The reaction to Moderation's word that a report was upheld (the experience-catalog storm, ADR 67): an experience upheld is
 * suspended by moderation at the clock's now, apart from its organiser's status, in the same transaction as the suspension is saved.
 * A report about anything else is another context's; an experience already suspended, or archived, is left as it is, so a fact
 * delivered twice changes nothing the second time.
 */
export class ReportUpheldIntegrationEventHandler extends EventHandler<ReportUpheldIntegrationEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: ReportUpheldIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'experience') return Result.ok();

    const experience = await this.experiences.findById(event.payload.subjectId);
    if (!experience) return Result.ok();

    if (!experience.suspendByModeration(event.payload.reportId, this.clock())) return Result.ok();

    const saved = await this.experiences.save(experience);
    if (saved.isFailure()) return saved;
    publishDomainEvents(experience, context);
    return Result.ok();
  }
}
