import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { DonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider, ProviderPayment } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { DonationPayment } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';
import { IDonationPaymentRepository } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentRepository';

/**
 * The anti-corruption reaction to a donation pledged in Sustainability (feature 80): the donation opens a payment of its own, asked of
 * the provider once, under `donation:<donationId>` as its reference and the donation's own idempotency key. The payment's id is its own;
 * the donation is found by the id Sustainability born it with. A donation whose payment is already under way opens nothing, so a fact
 * delivered twice asks the provider once, and a server killed before the provider answered asks it again under the same key and gets the
 * same payment. The donation's charge is never a booking's: it is in no `payments` row. It runs in a transaction of its own.
 *
 * The provider is asked before that transaction opens (ADR 205): `ask()` reads the donation's payment and asks for one still to be
 * requested. The transaction reads it again: a payment under way meanwhile opens nothing, as before; one still requested takes the
 * answer asked under its key, and one nothing was asked for is a conflict, so the fact is tried again and asks again.
 */
export class DonationPledgedIntegrationEventHandler extends EventHandler<DonationPledgedIntegrationEvent> {
  constructor(
    private readonly donations: IDonationPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The provider's payment for a donation whose payment is still to be requested, under its key; nothing for any other. */
  protected override async ask(event: DonationPledgedIntegrationEvent): Promise<IResult<AskedPayment | null>> {
    const { donationId, amount } = event.payload;
    const donation = await this.donationOf(donationId, amount);
    if (donation.isFailure() || donation.data.status !== 'requested') return Result.ok(null);

    const idempotencyKey = donation.data.providerIdempotencyKey;
    const answer = await this.provider.createPayment({
      amount,
      // Donations stay in euros (feature 87, ADR 86).
      currency: 'EUR',
      reference: `donation:${donationId}`,
      idempotencyKey,
    });
    return Result.ok({ idempotencyKey, answer });
  }

  async execute(event: DonationPledgedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { donationId, amount } = event.payload;

    const found = await this.donationOf(donationId, amount);
    if (found.isFailure()) return found;
    const donation = found.data;
    if (donation.status !== 'requested') return Result.ok();

    // The payment still to be requested takes the answer asked under its key; nothing asked means it changed since: tried again.
    const answered = await this.answerOf<AskedPayment | null>(event, context);
    if (answered.isFailure()) return answered;
    if (answered.data === null || answered.data.idempotencyKey !== donation.providerIdempotencyKey) {
      return Result.fail(
        new ConcurrencyConflictException('Payments', 'The donation changed since the provider was asked'),
      );
    }
    const asked = answered.data.answer;
    if (asked.isFailure()) return asked;

    const started = donation.beginAtProvider({ id: asked.data.id, payUrl: asked.data.payUrl });
    if (started.isFailure()) return started;

    const saved = await this.donations.save(donation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(donation, context);
    return Result.ok();
  }

  /** The donation's payment as it is stored, or the one it requests when none is. */
  private async donationOf(donationId: string, amount: number): Promise<IResult<DonationPayment>> {
    const donation = await this.donations.findByDonation(donationId);
    return donation ? Result.ok(donation) : DonationPayment.request({ donationId, amount });
  }
}

/** What the provider was asked for the donation's payment, before the transaction opened, and what it answered. */
type AskedPayment = { idempotencyKey: string; answer: IResult<ProviderPayment> };
