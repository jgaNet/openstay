import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationInterruptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { MonthlyDonationNoticeOwing } from '@Contexts/Notifications/Domain/MonthlyDonationNotice/MonthlyDonationNoticeOwing';

/**
 * The anti-corruption reaction to Sustainability's word that a monthly donation lapsed: its donor is owed the notice that tells them
 * (ADR 139). Sustainability's payload is read here and nowhere else in this context.
 */
export class MonthlyDonationInterruptedIntegrationEventHandler extends EventHandler<MonthlyDonationInterruptedIntegrationEvent> {
  constructor(private readonly owing: MonthlyDonationNoticeOwing) {
    super();
  }

  async execute(
    event: MonthlyDonationInterruptedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { monthlyDonationId, accountId, amount } = event.payload;
    const owed = await this.owing.owe({
      id: monthlyDonationId,
      kind: 'monthly-donation-interrupted',
      accountId,
      amount,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
