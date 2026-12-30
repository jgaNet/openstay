import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { onProgress, ProgressPorts } from './GuideProgressStep';
import { StartVisitGuideCommandEvent } from './StartVisitGuideCommandEvent';

/** A traveller starts a visit's guide, or resumes it, at a step or where they were (ADR 239). Refused UnknownGuideStep. */
export class StartVisitGuideCommandHandler extends CommandHandler<StartVisitGuideCommandEvent> {
  constructor(private readonly ports: ProgressPorts) {
    super();
  }

  async execute({ payload }: StartVisitGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onProgress(this.ports, { ...payload, accountId: caller.data.value }, context, (progress, steps, at) =>
      progress.start({ stepId: payload.stepId ?? null, steps, at }),
    );
  }
}
