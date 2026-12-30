import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { onProgress, ProgressPorts } from '@Contexts/Trips/Application/Commands/StartVisitGuide/GuideProgressStep';

import { CompleteVisitGuideStepCommandEvent } from './CompleteVisitGuideStepCommandEvent';

/**
 * A traveller finishes a step of a visit's guide (ADR 239): they are then at the next one; every step finished finishes the guide,
 * never the visit. Refused UnknownGuideStep.
 */
export class CompleteVisitGuideStepCommandHandler extends CommandHandler<CompleteVisitGuideStepCommandEvent> {
  constructor(private readonly ports: ProgressPorts) {
    super();
  }

  async execute({ payload }: CompleteVisitGuideStepCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return onProgress(this.ports, { ...payload, accountId: caller.data.value }, context, (progress, steps, at) =>
      progress.completeStep({ stepId: payload.stepId, steps, at }),
    );
  }
}
