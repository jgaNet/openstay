import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { onProgress, ProgressPorts } from '@Contexts/Trips/Application/Commands/StartVisitGuide/GuideProgressStep';

import { ResetVisitGuideProgressCommandEvent } from './ResetVisitGuideProgressCommandEvent';

/** A traveller sets their own progress in a visit's guide back to nothing; a companion's stays (ADR 239). */
export class ResetVisitGuideProgressCommandHandler extends CommandHandler<ResetVisitGuideProgressCommandEvent> {
  constructor(private readonly ports: ProgressPorts) {
    super();
  }

  async execute(
    { payload }: ResetVisitGuideProgressCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onProgress(this.ports, { ...payload, accountId: caller.data.value }, context, (progress, _steps, at) =>
      progress.reset({ at }),
    );
  }
}
