import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ApplyProviderDonationSubscriptionEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationSubscriptionEvent/ApplyProviderDonationSubscriptionEventEventCommandEvent';
import { IDonationLedger } from '@Contexts/Payments/Application/Ports/IDonationLedger';
import { IProviderFeeLedger } from '@Contexts/Payments/Application/Ports/IProviderFeeLedger';
import { monthlyDonationEntries } from '@Contexts/Payments/Application/Statement/DonationEntries';
import { providerMoment } from '@Contexts/Payments/Application/Statement/StatementEntries';
import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

const REFERENCE_PREFIX = 'monthly-donation:';

/**
 * Applies the provider's `subscription.charged` and `subscription.ended` to the monthly donation's subscription it is about (ADR 139),
 * found by the reference the provider keeps on it, or else by the provider's subscription id. A month taken is said once as a donation,
 * and its fee is kept in the fee ledger in the same transaction, at the moment Port Ouvert learned of it, as a donation's fee is (ADR 83),
 * and its charge and fee in the donations' ledger at the moment the provider gave, so the day's reconciliation counts them (ADR 41);
 * an end the donor did not ask for lapses it. A repeated webhook changes nothing: a charge counts once, and an ended subscription stays
 * as it ended.
 */
export class ApplyProviderDonationSubscriptionEventEventCommandHandler extends CommandHandler<ApplyProviderDonationSubscriptionEventEventCommandEvent> {
  /** The provider's webhook reaches it, and nobody signs in there; the signature is checked first (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly subscriptions: IDonationSubscriptionRepository,
    private readonly ledger: IDonationLedger,
    private readonly fees: IProviderFeeLedger,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ApplyProviderDonationSubscriptionEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (payload.type !== 'subscription.charged' && payload.type !== 'subscription.ended') return Result.ok();
    const { id, subscription: providerSubscription, reference, amount, fee, reason } = payload.data;

    const subscription = await this.#find(reference, providerSubscription);
    if (!subscription) return Result.ok();

    if (payload.type === 'subscription.ended') {
      subscription.providerEnded(typeof reason === 'string' ? reason : 'unknown');
      const saved = await this.subscriptions.save(subscription);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(subscription, context);
      return Result.ok();
    }

    const charged = subscription.providerCharged({
      chargeId: typeof id === 'string' ? id : '',
      subscriptionId: typeof providerSubscription === 'string' ? providerSubscription : null,
      amount: typeof amount === 'number' ? amount : Number.NaN,
      fee: typeof fee === 'number' ? fee : Number.NaN,
    });
    if (charged.isFailure()) return charged;
    if (!charged.data) return Result.ok();

    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(subscription, context);

    // The month counts in the month Port Ouvert learned of it, by its clock, as a donation's does (ADR 83).
    await this.fees.record({
      fact: `provider-fee:${id as string}`,
      kind: 'donation',
      took: amount as number,
      fee: fee as number,
      at: this.clock().toISOString(),
    });
    await this.ledger.record(
      monthlyDonationEntries(
        { invoice: id as string, reference: subscription.reference, amount: amount as number, fee: fee as number },
        providerMoment(payload.created, this.clock()).toISOString(),
      ),
    );
    return Result.ok();
  }

  async #find(reference: unknown, providerSubscription: unknown): Promise<DonationSubscription | null> {
    if (typeof reference === 'string' && reference.startsWith(REFERENCE_PREFIX)) {
      const found = await this.subscriptions.findByMonthlyDonation(reference.slice(REFERENCE_PREFIX.length));
      if (found) return found;
    }
    return typeof providerSubscription === 'string' ? this.subscriptions.findByProviderId(providerSubscription) : null;
  }
}
