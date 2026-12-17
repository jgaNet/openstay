import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ExperienceReinstatedEvent } from '@Contexts/Experiences/Domain/Experience/ExperienceEvents';

/**
 * Tells the audit log (Backoffice) that an administrator reinstated an experience, in the words of the shared contract:
 * `experience-reinstated`, about the experience, with the administrator's note and the time of the decision. It is published through
 * the outbox, in the same transaction as the reaction's own work, so the entry exists exactly when the reinstatement does.
 */
export class ExperienceReinstatedHandler extends EventHandler<ExperienceReinstatedEvent> {
  async execute(event: ExperienceReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { experienceId, note, adminId, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'experience-reinstated',
        subjectId: experienceId,
        adminId,
        note,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
