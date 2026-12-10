import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationAmountChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a new monthly amount (ADR 139): the provider takes it from the next month on, nothing prorated, then
 * the subscription keeps it. One that ended, or that already has the amount, asks nothing. The request carries a key of the change, so a
 * fact delivered twice changes the provider once. A provider that fails leaves it as it was, and the fact is delivered again.
 */
export class MonthlyDonationAmountChangedIntegrationEventHandler extends EventHandler<MonthlyDonationAmountChangedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(
    event: MonthlyDonationAmountChangedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { monthlyDonationId, amount, at } = event.payload;
    const subscription = await this.subscriptions.findByMonthlyDonation(monthlyDonationId);
    if (!subscription || subscription.isEnded || subscription.amount === amount) return Result.ok();

    const target = subscription.providerTarget;
    if (target !== null) {
      const changed = await this.provider.changeSubscriptionAmount({
        subscription: target,
        amount,
        // Donations stay in euros (feature 87, ADR 86).
        currency: 'EUR',
        idempotencyKey: `donation-subscription-amount:${monthlyDonationId}:${amount}:${at}`,
      });
      if (changed.isFailure()) return changed;
    }

    const kept = subscription.amountChanged(amount);
    if (kept.isFailure()) return kept;
    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }
}
