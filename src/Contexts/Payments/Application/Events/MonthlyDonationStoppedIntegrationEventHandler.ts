import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationStoppedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a monthly donation its donor stopped (ADR 139): the provider ends the subscription, with no month
 * taken after the one paid and none refunded, then the subscription is cancelled. One the provider never answered is cancelled with
 * nothing to ask; one that already ended asks nothing. A provider that fails leaves it as it was, and the fact is delivered again.
 */
export class MonthlyDonationStoppedIntegrationEventHandler extends EventHandler<MonthlyDonationStoppedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(event: MonthlyDonationStoppedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const subscription = await this.subscriptions.findByMonthlyDonation(event.payload.monthlyDonationId);
    if (!subscription || subscription.isEnded) return Result.ok();

    const target = subscription.providerTarget;
    if (target !== null) {
      const ended = await this.provider.endSubscription({
        subscription: target,
        idempotencyKey: `donation-subscription-end:${subscription.monthlyDonationId}`,
      });
      if (ended.isFailure()) return ended;
    }

    subscription.endAtDonorsWord();
    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }
}
