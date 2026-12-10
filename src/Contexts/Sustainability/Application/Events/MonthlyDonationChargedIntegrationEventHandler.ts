import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { MonthlyDonationChargedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { Donation } from '@Contexts/Sustainability/Domain/Donation/Donation';
import { IDonationRepository } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationRepository';
import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

/**
 * Payments' word that the provider took a month of a monthly donation (ADR 139): the month is a donation of its own, received paid with
 * the provider's fee and naming the pledge, and the first one makes the pledge active. The pledge counts a charge once, so a word
 * delivered twice makes one donation. Both are saved in the reaction's one transaction.
 */
export class MonthlyDonationChargedIntegrationEventHandler extends EventHandler<MonthlyDonationChargedIntegrationEvent> {
  constructor(
    private readonly monthlyDonations: IMonthlyDonationRepository,
    private readonly donations: IDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: MonthlyDonationChargedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, chargeId, amount, fee } = event.payload;
    const monthly = await this.monthlyDonations.findById(monthlyDonationId);
    if (!monthly) return Result.ok();

    const at = this.clock();
    if (!monthly.receiveMonth({ chargeId, at })) return Result.ok();

    const donation = Donation.receive({
      accountId: monthly.accountId,
      monthlyDonationId,
      amount,
      fee,
      public: monthly.public,
      name: monthly.name,
      at,
    });
    if (donation.isFailure()) return donation;

    const savedMonthly = await this.monthlyDonations.save(monthly);
    if (savedMonthly.isFailure()) return savedMonthly;
    const savedDonation = await this.donations.save(donation.data);
    if (savedDonation.isFailure()) return savedDonation;

    publishDomainEvents(monthly, context);
    publishDomainEvents(donation.data, context);
    return Result.ok();
  }
}
