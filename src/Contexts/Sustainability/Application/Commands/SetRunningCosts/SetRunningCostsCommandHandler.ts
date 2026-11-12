import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Month } from '@Contexts/Sustainability/Domain/Transparency/Month';
import { RunningCosts } from '@Contexts/Sustainability/Domain/Transparency/RunningCosts';
import { IRunningCostsRepository } from '@Contexts/Sustainability/Domain/Transparency/Ports/IRunningCostsRepository';
import { IAdministrators } from '@Contexts/Sustainability/Application/Ports/IAdministrators';

import { SetRunningCostsCommandEvent } from './SetRunningCostsCommandEvent';

/**
 * Enters a month's running costs when an administrator asks (feature 82, ADR 83). Only an administrator enters them: Accounts decides who is
 * one, through the port, and anyone else is refused at once with NotAllowed. Entering them again replaces the month's; the time they were
 * entered is the clock's, given by the wiring, and the aggregate refuses an amount that is not a whole number of cents, 0 or more.
 */
export class SetRunningCostsCommandHandler extends CommandHandler<SetRunningCostsCommandEvent> {
  constructor(
    private readonly costs: IRunningCostsRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetRunningCostsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Sustainability');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Sustainability', 'Only an administrator enters running costs'));
    }
    return Result.ok();
  }

  async execute({ payload }: SetRunningCostsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return by;

    const month = Month.create(payload.month);
    if (month.isFailure()) return month;

    const decision = {
      amount: payload.amount,
      adminId: by.data.value,
      at: this.clock().toISOString(),
    };

    const existing = await this.costs.findByMonth(month.data.key);
    let costs: RunningCosts;
    if (existing) {
      const replaced = existing.replace(decision);
      if (replaced.isFailure()) return replaced;
      costs = existing;
    } else {
      const created = RunningCosts.create({ month: month.data.key, ...decision });
      if (created.isFailure()) return created;
      costs = created.data;
    }

    const saved = await this.costs.save(costs);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(costs, context);
    return Result.ok({ month: costs.month, amount: costs.amount });
  }
}
