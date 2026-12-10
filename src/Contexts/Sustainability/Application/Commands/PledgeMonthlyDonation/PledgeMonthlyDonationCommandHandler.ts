import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { NoPaymentProvider } from '@Contexts/Sustainability/Domain/Donation/DonationExceptions';
import { MonthlyDonation } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonation';
import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

import { PledgeMonthlyDonationCommandEvent } from './PledgeMonthlyDonationCommandEvent';

/**
 * A signed-in account pledges a monthly donation (ADR 139). It is the account's own, and without a payment provider it is refused, as a
 * donation is. The result is its id, which Payments opens the provider's subscription by.
 */
export class PledgeMonthlyDonationCommandHandler extends CommandHandler<PledgeMonthlyDonationCommandEvent> {
  constructor(
    private readonly monthlyDonations: IMonthlyDonationRepository,
    private readonly payments: IDonationPayments,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PledgeMonthlyDonationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return by;

    const monthly = MonthlyDonation.pledgeMonthly({
      accountId: by.data.value,
      amount: payload.amount,
      public: payload.public,
      name: payload.name,
      at: this.clock(),
    });
    if (monthly.isFailure()) return monthly;
    if (!(await this.payments.providerAvailable())) return Result.fail(new NoPaymentProvider());

    const saved = await this.monthlyDonations.save(monthly.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(monthly.data, context);
    return Result.ok({ id: monthly.data.toSnapshot().id });
  }
}
