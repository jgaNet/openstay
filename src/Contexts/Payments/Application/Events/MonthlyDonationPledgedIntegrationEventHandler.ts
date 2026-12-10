import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a monthly donation pledged in Sustainability (ADR 139): the pledge opens a subscription of its own,
 * asked of the provider once, under `monthly-donation:<id>` as its reference and the pledge's own idempotency key. A subscription
 * already under way opens nothing, so a fact delivered twice asks the provider once, and a server killed before the provider answered
 * asks it again under the same key and gets the same subscription. It runs in a transaction of its own.
 */
export class MonthlyDonationPledgedIntegrationEventHandler extends EventHandler<MonthlyDonationPledgedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(event: MonthlyDonationPledgedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, amount } = event.payload;

    let subscription = await this.subscriptions.findByMonthlyDonation(monthlyDonationId);
    if (!subscription) {
      const requested = DonationSubscription.request({ monthlyDonationId, amount });
      if (requested.isFailure()) return requested;
      subscription = requested.data;
    }
    if (subscription.status !== 'requested') return Result.ok();

    const asked = await this.provider.createSubscription({
      amount,
      // Donations stay in euros (feature 87, ADR 86).
      currency: 'EUR',
      reference: subscription.reference,
      idempotencyKey: subscription.providerIdempotencyKey,
    });
    if (asked.isFailure()) return asked;

    const started = subscription.openAtProvider({ id: asked.data.id, payUrl: asked.data.payUrl });
    if (started.isFailure()) return started;

    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }
}
