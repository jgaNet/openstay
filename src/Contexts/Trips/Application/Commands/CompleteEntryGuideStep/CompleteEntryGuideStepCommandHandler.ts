import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import {
  EntryProgressPorts,
  onEntryProgress,
} from '@Contexts/Trips/Application/Commands/StartVisitGuide/GuideProgressStep';

import { CompleteEntryGuideStepCommandEvent } from './CompleteEntryGuideStepCommandEvent';

/**
 * The owner of an agenda finishes a step of the guide of one of its entries (ADR 243): they are then at the next one; every step
 * finished finishes the guide, never the entry. Refused a guide not found, UnknownGuideStep.
 */
export class CompleteEntryGuideStepCommandHandler extends CommandHandler<CompleteEntryGuideStepCommandEvent> {
  constructor(private readonly ports: EntryProgressPorts) {
    super();
  }

  async execute({ payload }: CompleteEntryGuideStepCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onEntryProgress(
      this.ports,
      { entryId: payload.entryId, accountId: caller.data.value },
      context,
      (progress, steps, at) => progress.completeStep({ stepId: payload.stepId, steps, at }),
    );
  }
}
