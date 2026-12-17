import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ReportReversedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

/**
 * The reaction to Moderation's word that an upheld decision was reversed on appeal (ADR 154): an experience it suspended by moderation
 * is shown again as its status says, as a reinstatement makes it, at the clock's now. A subject that is not an experience is another
 * context's; an experience no longer suspended, or archived, is left as it is, so a fact delivered twice changes nothing the second time.
 */
export class ReportReversedIntegrationEventHandler extends EventHandler<ReportReversedIntegrationEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: ReportReversedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'experience') return Result.ok();

    const experience = await this.experiences.findById(event.payload.subjectId);
    if (!experience) return Result.ok();

    if (!experience.liftModerationSuspension(this.clock())) return Result.ok();

    const saved = await this.experiences.save(experience);
    if (saved.isFailure()) return saved;
    publishDomainEvents(experience, context);
    return Result.ok();
  }
}
