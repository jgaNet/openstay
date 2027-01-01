import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import {
  EntryProgressPorts,
  onEntryProgress,
} from '@Contexts/Trips/Application/Commands/StartVisitGuide/GuideProgressStep';

import { ResetEntryGuideProgressCommandEvent } from './ResetEntryGuideProgressCommandEvent';

/**
 * The owner of an agenda starts the guide of one of its entries over (ADR 243): nothing finished, no step. Refused a guide not found.
 */
export class ResetEntryGuideProgressCommandHandler extends CommandHandler<ResetEntryGuideProgressCommandEvent> {
  constructor(private readonly ports: EntryProgressPorts) {
    super();
  }

  async execute(
    { payload }: ResetEntryGuideProgressCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onEntryProgress(
      this.ports,
      { entryId: payload.entryId, accountId: caller.data.value },
      context,
      (progress, _steps, at) => progress.reset({ at }),
    );
  }
}
