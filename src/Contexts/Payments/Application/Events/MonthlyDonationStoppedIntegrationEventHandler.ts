import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationStoppedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a monthly donation its donor stopped (ADR 139): the provider ends the subscription, with no month
 * taken after the one paid and none refunded, then the subscription is cancelled. One the provider never answered is cancelled with
 * nothing to ask; one that already ended asks nothing. A provider that fails leaves it as it was, and the fact is delivered again.
 *
 * The provider is asked before the reaction's transaction opens (ADR 205): `ask()` reads the subscription and asks the provider to
 * end the subscription it knows it by. The transaction reads it again: one that ended meanwhile changes nothing, as before; one the
 * provider knows by another subscription than the one asked — a month that named its subscription since — or one nothing was asked
 * for while the provider knows it, is a conflict, so the fact is tried again and asks again.
 */
export class MonthlyDonationStoppedIntegrationEventHandler extends EventHandler<MonthlyDonationStoppedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The provider asked to end the subscription it knows, when one is to end; nothing otherwise. */
  protected override async ask(event: MonthlyDonationStoppedIntegrationEvent): Promise<IResult<AskedEnd | null>> {
    const subscription = await this.subscriptions.findByMonthlyDonation(event.payload.monthlyDonationId);
    const target = subscription?.providerTarget ?? null;
    if (!subscription || subscription.isEnded || target === null) return Result.ok(null);

    const answer = await this.provider.endSubscription({
      subscription: target,
      idempotencyKey: `donation-subscription-end:${subscription.monthlyDonationId}`,
    });
    return Result.ok({ target, answer });
  }

  async execute(event: MonthlyDonationStoppedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const subscription = await this.subscriptions.findByMonthlyDonation(event.payload.monthlyDonationId);
    if (!subscription || subscription.isEnded) return Result.ok();

    // The provider ended the subscription it knows it by now, or the subscription changed since it was asked: tried again.
    const target = subscription.providerTarget;
    if (target !== null) {
      const asked = await this.answerOf<AskedEnd | null>(event, context);
      if (asked.isFailure()) return asked;
      if (asked.data === null || asked.data.target !== target) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The subscription changed since the provider was asked'),
        );
      }
      if (asked.data.answer.isFailure()) return asked.data.answer;
    }

    subscription.endAtDonorsWord();
    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }
}

/** What the provider was asked to end, before the transaction opened, and what it answered. */
type AskedEnd = { target: string; answer: IResult<undefined> };
