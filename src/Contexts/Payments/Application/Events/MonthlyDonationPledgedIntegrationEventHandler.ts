import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider, ProviderSubscription } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a monthly donation pledged in Sustainability (ADR 139): the pledge opens a subscription of its own,
 * asked of the provider once, under `monthly-donation:<id>` as its reference and the pledge's own idempotency key. A subscription
 * already under way opens nothing, so a fact delivered twice asks the provider once, and a server killed before the provider answered
 * asks it again under the same key and gets the same subscription. It runs in a transaction of its own.
 *
 * The provider is asked before that transaction opens (ADR 205): `ask()` reads the subscription and asks for one still to be
 * requested. The transaction reads it again: a subscription under way meanwhile opens nothing, as before; one still requested takes
 * the answer asked under its key, and one nothing was asked for is a conflict, so the fact is tried again and asks again.
 */
export class MonthlyDonationPledgedIntegrationEventHandler extends EventHandler<MonthlyDonationPledgedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The provider's subscription for a pledge whose subscription is still to be requested, under its key; nothing for any other. */
  protected override async ask(
    event: MonthlyDonationPledgedIntegrationEvent,
  ): Promise<IResult<AskedSubscription | null>> {
    const { monthlyDonationId, amount } = event.payload;
    const subscription = await this.subscriptionOf(monthlyDonationId, amount);
    if (subscription.isFailure() || subscription.data.status !== 'requested') return Result.ok(null);

    const idempotencyKey = subscription.data.providerIdempotencyKey;
    const answer = await this.provider.createSubscription({
      amount,
      // Donations stay in euros (feature 87, ADR 86).
      currency: 'EUR',
      reference: subscription.data.reference,
      idempotencyKey,
    });
    return Result.ok({ idempotencyKey, answer });
  }

  async execute(event: MonthlyDonationPledgedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, amount } = event.payload;

    const found = await this.subscriptionOf(monthlyDonationId, amount);
    if (found.isFailure()) return found;
    const subscription = found.data;
    if (subscription.status !== 'requested') return Result.ok();

    // The subscription still to be requested takes the answer asked under its key; nothing asked means it changed since: tried again.
    const answered = await this.answerOf<AskedSubscription | null>(event, context);
    if (answered.isFailure()) return answered;
    if (answered.data === null || answered.data.idempotencyKey !== subscription.providerIdempotencyKey) {
      return Result.fail(
        new ConcurrencyConflictException('Payments', 'The subscription changed since the provider was asked'),
      );
    }
    const asked = answered.data.answer;
    if (asked.isFailure()) return asked;

    const started = subscription.openAtProvider({ id: asked.data.id, payUrl: asked.data.payUrl });
    if (started.isFailure()) return started;

    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }

  /** The pledge's subscription as it is stored, or the one it requests when none is. */
  private async subscriptionOf(monthlyDonationId: string, amount: number): Promise<IResult<DonationSubscription>> {
    const subscription = await this.subscriptions.findByMonthlyDonation(monthlyDonationId);
    return subscription ? Result.ok(subscription) : DonationSubscription.request({ monthlyDonationId, amount });
  }
}

/** What the provider was asked for the pledge's subscription, before the transaction opened, and what it answered. */
type AskedSubscription = { idempotencyKey: string; answer: IResult<ProviderSubscription> };
