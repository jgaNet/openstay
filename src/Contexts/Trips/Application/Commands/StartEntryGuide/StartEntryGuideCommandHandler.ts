import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import {
  EntryProgressPorts,
  onEntryProgress,
} from '@Contexts/Trips/Application/Commands/StartVisitGuide/GuideProgressStep';

import { StartEntryGuideCommandEvent } from './StartEntryGuideCommandEvent';

/**
 * The owner of an agenda starts the guide of one of its entries (ADR 243), at its first step or the one they name, as a traveller
 * starts a visit's (ADR 239). Refused a guide not found, UnknownGuideStep.
 */
export class StartEntryGuideCommandHandler extends CommandHandler<StartEntryGuideCommandEvent> {
  constructor(private readonly ports: EntryProgressPorts) {
    super();
  }

  async execute({ payload }: StartEntryGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onEntryProgress(
      this.ports,
      { entryId: payload.entryId, accountId: caller.data.value },
      context,
      (progress, steps, at) => progress.start({ stepId: payload.stepId ?? null, steps, at }),
    );
  }
}
