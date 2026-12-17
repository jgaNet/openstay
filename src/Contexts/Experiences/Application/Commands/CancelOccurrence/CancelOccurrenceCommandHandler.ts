import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceOccurrenceRepository } from '@Contexts/Experiences/Domain/ExperienceOccurrence/Ports/IExperienceOccurrenceRepository';

import { CancelOccurrenceCommandEvent } from './CancelOccurrenceCommandEvent';

/** Cancels an occurrence of an experience, as its organiser. Its answer is the occurrence's id. */
export class CancelOccurrenceCommandHandler extends CommandHandler<CancelOccurrenceCommandEvent> {
  constructor(
    private readonly occurrences: IExperienceOccurrenceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: CancelOccurrenceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const occurrence = await this.occurrences.findById(payload.occurrenceId);
    if (!occurrence) {
      return Result.fail(
        new NotFoundException('Experiences', 'Occurrence not found', { occurrenceId: payload.occurrenceId }),
      );
    }

    const cancelled = occurrence.cancel(
      await actorIn(occurrence.organiser.organisationId, by.data, this.organisers),
      this.clock(),
    );
    if (cancelled.isFailure()) return cancelled;

    const saved = await this.occurrences.save(occurrence);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(occurrence, context);
    return Result.ok({ id: cancelled.data });
  }
}
