import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationAmountChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * The anti-corruption reaction to a new monthly amount (ADR 139): the provider takes it from the next month on, nothing prorated, then
 * the subscription keeps it. One that ended, or that already has the amount, asks nothing. The request carries a key of the change, so a
 * fact delivered twice changes the provider once. A provider that fails leaves it as it was, and the fact is delivered again.
 *
 * The provider is asked before the reaction's transaction opens (ADR 205): `ask()` reads the subscription and asks the provider to
 * change the subscription it knows it by. The transaction reads it again: one that ended, or has the amount, meanwhile changes nothing,
 * as before; one the provider knows by another subscription than the one asked, or one nothing was asked for while the provider knows
 * it, is a conflict, so the fact is tried again and asks again — under the same key, which changes the provider once.
 */
export class MonthlyDonationAmountChangedIntegrationEventHandler extends EventHandler<MonthlyDonationAmountChangedIntegrationEvent> {
  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The provider asked to take the new amount on the subscription it knows, when one is to change; nothing otherwise. */
  protected override async ask(
    event: MonthlyDonationAmountChangedIntegrationEvent,
  ): Promise<IResult<AskedChange | null>> {
    const { monthlyDonationId, amount, at } = event.payload;
    const subscription = await this.subscriptions.findByMonthlyDonation(monthlyDonationId);
    const target = subscription?.providerTarget ?? null;
    if (!subscription || !changes(subscription, amount) || target === null) return Result.ok(null);

    const answer = await this.provider.changeSubscriptionAmount({
      subscription: target,
      amount,
      // Donations stay in euros (feature 87, ADR 86).
      currency: 'EUR',
      idempotencyKey: `donation-subscription-amount:${monthlyDonationId}:${amount}:${at}`,
    });
    return Result.ok({ target, answer });
  }

  async execute(
    event: MonthlyDonationAmountChangedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { amount } = event.payload;
    const subscription = await this.subscriptions.findByMonthlyDonation(event.payload.monthlyDonationId);
    if (!subscription || !changes(subscription, amount)) return Result.ok();

    // The provider changed the subscription it knows it by now, or the subscription changed since it was asked: tried again.
    const target = subscription.providerTarget;
    if (target !== null) {
      const asked = await this.answerOf<AskedChange | null>(event, context);
      if (asked.isFailure()) return asked;
      if (asked.data === null || asked.data.target !== target) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The subscription changed since the provider was asked'),
        );
      }
      if (asked.data.answer.isFailure()) return asked.data.answer;
    }

    const kept = subscription.amountChanged(amount);
    if (kept.isFailure()) return kept;
    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    publishDomainEvents(subscription, context);
    return Result.ok();
  }
}

/** What the provider was asked to change, before the transaction opened, and what it answered. */
type AskedChange = { target: string; answer: IResult<undefined> };

/** Whether the new amount changes the subscription: one that has not ended and does not have it already. */
function changes(subscription: DonationSubscription, amount: number): boolean {
  return !subscription.isEnded && subscription.amount !== amount;
}
