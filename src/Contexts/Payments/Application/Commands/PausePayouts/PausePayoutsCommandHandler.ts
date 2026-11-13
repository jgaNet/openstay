import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { PayoutStatusView } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseReadModels';
import { IPayoutPauseRepository } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseRepository';

import { PausePayoutsCommandEvent } from './PausePayoutsCommandEvent';

/**
 * Pauses every payout when an administrator asks (feature 100, ADR 98). Accounts decides who is an administrator, through the port, and
 * anyone else is refused at once with NotAllowed. The moment of the pause is the clock's, given by the wiring. The pause is saved in the
 * transaction the sweep reads it in, so once the pause is answered no server sends a payout.
 */
export class PausePayoutsCommandHandler extends CommandHandler<PausePayoutsCommandEvent> {
  constructor(
    private readonly pauses: IPayoutPauseRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: PausePayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Payments', 'Only an administrator pauses the payouts'));
    }
    return Result.ok();
  }

  async execute({ payload }: PausePayoutsCommandEvent, context: ExecutionContext): Promise<IResult<PayoutStatusView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const pause = await this.pauses.current();
    const paused = pause.pause({ reason: payload.reason, adminId: by.data.value, at: this.clock().toISOString() });
    if (paused.isFailure()) return Result.fail(paused.error);

    const saved = await this.pauses.save(pause);
    if (saved.isFailure()) return Result.fail(saved.error);

    this.publishDomainEvents(pause, context);
    const s = pause.toSnapshot();
    return Result.ok({ paused: s.paused, since: s.since, reason: s.reason });
  }
}
