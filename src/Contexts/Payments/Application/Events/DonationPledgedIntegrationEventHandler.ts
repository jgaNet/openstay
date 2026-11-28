import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { DonationPayment } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';
import { IDonationPaymentRepository } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentRepository';

/**
 * The anti-corruption reaction to a donation pledged in Sustainability (feature 80): the donation opens a payment of its own, asked of
 * the provider once, under `donation:<donationId>` as its reference and the donation's own idempotency key. The payment's id is its own;
 * the donation is found by the id Sustainability born it with. A donation whose payment is already under way opens nothing, so a fact
 * delivered twice asks the provider once, and a server killed before the provider answered asks it again under the same key and gets the
 * same payment. The donation's charge is never a booking's: it is in no `payments` row. It runs in a transaction of its own.
 */
export class DonationPledgedIntegrationEventHandler extends EventHandler<DonationPledgedIntegrationEvent> {
  constructor(
    private readonly donations: IDonationPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(event: DonationPledgedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { donationId, amount } = event.payload;

    let donation = await this.donations.findByDonation(donationId);
    if (!donation) {
      const requested = DonationPayment.request({ donationId, amount });
      if (requested.isFailure()) return requested;
      donation = requested.data;
    }
    if (donation.status !== 'requested') return Result.ok();

    const asked = await this.provider.createPayment({
      amount,
      // Donations stay in euros (feature 87, ADR 86).
      currency: 'EUR',
      reference: `donation:${donationId}`,
      idempotencyKey: donation.providerIdempotencyKey,
    });
    if (asked.isFailure()) return asked;

    const started = donation.beginAtProvider({ id: asked.data.id, payUrl: asked.data.payUrl });
    if (started.isFailure()) return started;

    const saved = await this.donations.save(donation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(donation, context);
    return Result.ok();
  }
}
