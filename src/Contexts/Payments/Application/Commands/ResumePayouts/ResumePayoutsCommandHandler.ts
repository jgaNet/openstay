import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { PayoutStatusView } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseReadModels';
import { IPayoutPauseRepository } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseRepository';

import { ResumePayoutsCommandEvent } from './ResumePayoutsCommandEvent';

/**
 * Resumes the payouts when an administrator asks (feature 100, ADR 98). Anyone else is refused at once with NotAllowed; resuming when
 * not paused is refused by the aggregate. Nothing is paid here: the sweep pays what is due at its next run, by the schedules as before.
 */
export class ResumePayoutsCommandHandler extends CommandHandler<ResumePayoutsCommandEvent> {
  constructor(
    private readonly pauses: IPayoutPauseRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: ResumePayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Payments', 'Only an administrator resumes the payouts'));
    }
    return Result.ok();
  }

  async execute(_: ResumePayoutsCommandEvent, context: ExecutionContext): Promise<IResult<PayoutStatusView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const pause = await this.pauses.current();
    const resumed = pause.resume({ adminId: by.data.value, at: this.clock().toISOString() });
    if (resumed.isFailure()) return Result.fail(resumed.error);

    const saved = await this.pauses.save(pause);
    if (saved.isFailure()) return Result.fail(saved.error);

    this.publishDomainEvents(pause, context);
    return Result.ok({ paused: false, since: null, reason: null });
  }
}
