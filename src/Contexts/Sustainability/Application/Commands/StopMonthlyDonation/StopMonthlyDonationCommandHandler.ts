import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

import { StopMonthlyDonationCommandEvent } from './StopMonthlyDonationCommandEvent';

/**
 * A donor stops their monthly donation (ADR 139): the pledge decides whether the caller is its donor and whether it still runs. Payments
 * then ends the provider's subscription, with no month taken after the one already paid.
 */
export class StopMonthlyDonationCommandHandler extends CommandHandler<StopMonthlyDonationCommandEvent> {
  constructor(
    private readonly monthlyDonations: IMonthlyDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: StopMonthlyDonationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return by;

    const monthly = await this.monthlyDonations.findById(payload.monthlyDonationId);
    if (!monthly) return Result.fail(new NotFoundException('Sustainability', 'Monthly donation not found'));

    const stopped = monthly.stop({ by: by.data.value, at: this.clock() });
    if (stopped.isFailure()) return stopped;

    const saved = await this.monthlyDonations.save(monthly);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(monthly, context);
    return Result.ok({ id: stopped.data });
  }
}
