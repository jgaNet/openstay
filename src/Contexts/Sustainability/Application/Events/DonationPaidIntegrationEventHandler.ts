import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { DonationPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationPaymentIntegrationEvents';

import { IDonationRepository } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationRepository';

/** Payments' word that a donation is paid: the donation is `paid`, with its fee, and `paid` is final (request 80). */
export class DonationPaidIntegrationEventHandler extends EventHandler<DonationPaidIntegrationEvent> {
  constructor(
    private readonly donations: IDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: DonationPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const donation = await this.donations.findById(event.payload.donationId);
    if (!donation) return Result.ok();

    donation.markPaid({ fee: event.payload.fee, at: this.clock() });
    const saved = await this.donations.save(donation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(donation, context);
    return Result.ok();
  }
}
