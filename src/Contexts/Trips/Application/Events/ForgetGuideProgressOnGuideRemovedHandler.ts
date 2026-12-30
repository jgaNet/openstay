import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IGuideProgressRepository } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressRepository';
import { VisitGuideRemovedEvent } from '@Contexts/Trips/Domain/VisitGuide/VisitGuideEvents';

/** A visit's guide was removed, and every traveller's progress in it is forgotten (ADR 239). Told twice, it finds none left. */
export class ForgetGuideProgressOnGuideRemovedHandler extends EventHandler<VisitGuideRemovedEvent> {
  constructor(private readonly progress: IGuideProgressRepository) {
    super();
  }

  async execute(event: VisitGuideRemovedEvent): Promise<IResult<unknown>> {
    await this.progress.forgetVisit(event.payload.visitId);
    return Result.ok();
  }
}
