import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ApplyProviderDonationEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationEvent/ApplyProviderDonationEventEventCommandEvent';
import { IDonationLedger } from '@Contexts/Payments/Application/Ports/IDonationLedger';
import { IProviderFeeLedger } from '@Contexts/Payments/Application/Ports/IProviderFeeLedger';
import { donationEntries } from '@Contexts/Payments/Application/Statement/DonationEntries';
import { providerMoment } from '@Contexts/Payments/Application/Statement/StatementEntries';
import { IDonationPaymentRepository } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentRepository';

/**
 * Applies the provider's `payment.succeeded` and `payment.failed` to the donation's payment it is about, found by the provider's payment
 * id (feature 80). A payment that is not a donation's is nothing to move here: the booking's command applies it. A success is written to
 * the donations' ledger in the same transaction, at the moment the provider gave, so reconciliation counts it. A repeated webhook changes
 * nothing, since `paid` and `failed` are final in the aggregate: twice counts once.
 */
export class ApplyProviderDonationEventEventCommandHandler extends CommandHandler<ApplyProviderDonationEventEventCommandEvent> {
  /** The provider's webhook reaches it, and nobody signs in there; the signature is checked first (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly donations: IDonationPaymentRepository,
    private readonly ledger: IDonationLedger,
    private readonly fees: IProviderFeeLedger,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ApplyProviderDonationEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (payload.type !== 'payment.succeeded' && payload.type !== 'payment.failed') return Result.ok();

    const { id, amount, fee, reason } = payload.data;
    if (typeof id !== 'string') return Result.ok();

    const donation = await this.donations.findByProviderPaymentId(id);
    if (!donation) return Result.ok();

    const before = donation.status;
    if (payload.type === 'payment.failed') {
      donation.providerFailed(typeof reason === 'string' ? reason : 'unknown');
    } else {
      const succeeded = donation.providerSucceeded({
        amount: typeof amount === 'number' ? amount : Number.NaN,
        fee: typeof fee === 'number' ? fee : Number.NaN,
      });
      if (succeeded.isFailure()) return succeeded;
    }

    const saved = await this.donations.save(donation);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(donation, context);

    if (before !== 'paid' && donation.status === 'paid') {
      // The success counts in the month Port Ouvert learned of it, by its clock, as a booking's does (features 82 and 83, ADR 83).
      await this.fees.record({
        fact: `provider-fee:${id}`,
        kind: 'donation',
        took: donation.amount,
        fee: donation.fee,
        at: this.clock().toISOString(),
      });
      await this.ledger.record(donationEntries(donation, providerMoment(payload.created, this.clock()).toISOString()));
    }
    return Result.ok();
  }
}
