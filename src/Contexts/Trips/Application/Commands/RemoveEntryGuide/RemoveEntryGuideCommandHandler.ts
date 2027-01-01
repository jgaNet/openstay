import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

import { RemoveEntryGuideCommandEvent } from './RemoveEntryGuideCommandEvent';

/**
 * The owner of an agenda removes the guide of one of its entries (ADR 243), its sounds with it. Answers the guide's id. Refused a guide
 * not found: none, or one that is not in their agenda.
 */
export class RemoveEntryGuideCommandHandler extends CommandHandler<RemoveEntryGuideCommandEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RemoveEntryGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;

    const guide = await this.guides.findByVisit(payload.entryId);
    if (!guide || guide.ownerId !== by) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    guide.remove({ by, at: this.clock() });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(guide, context);
    return Result.ok({ id: guide.id });
  }
}
