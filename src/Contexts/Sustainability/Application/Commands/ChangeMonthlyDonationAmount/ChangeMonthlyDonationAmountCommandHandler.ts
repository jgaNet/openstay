import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

import { ChangeMonthlyDonationAmountCommandEvent } from './ChangeMonthlyDonationAmountCommandEvent';

/**
 * A donor changes the amount of their monthly donation (ADR 139): the pledge decides whether the caller is its donor, whether it runs
 * and whether the amount is one. Payments then asks the provider to take it from the next month on.
 */
export class ChangeMonthlyDonationAmountCommandHandler extends CommandHandler<ChangeMonthlyDonationAmountCommandEvent> {
  constructor(
    private readonly monthlyDonations: IMonthlyDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ChangeMonthlyDonationAmountCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return by;

    const monthly = await this.monthlyDonations.findById(payload.monthlyDonationId);
    if (!monthly) return Result.fail(new NotFoundException('Sustainability', 'Monthly donation not found'));

    const changed = monthly.changeAmount({ by: by.data.value, amount: payload.amount, at: this.clock() });
    if (changed.isFailure()) return changed;

    const saved = await this.monthlyDonations.save(monthly);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(monthly, context);
    return Result.ok({ id: changed.data });
  }
}
