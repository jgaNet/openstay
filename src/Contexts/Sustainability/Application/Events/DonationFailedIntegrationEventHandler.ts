import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { DonationFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationPaymentIntegrationEvents';

import { IDonationRepository } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationRepository';

/** Payments' word that a donation's payment failed: the donation is `failed`, and its donor may give again (request 80). */
export class DonationFailedIntegrationEventHandler extends EventHandler<DonationFailedIntegrationEvent> {
  constructor(
    private readonly donations: IDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: DonationFailedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const donation = await this.donations.findById(event.payload.donationId);
    if (!donation) return Result.ok();

    donation.markFailed({ at: this.clock() });
    const saved = await this.donations.save(donation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(donation, context);
    return Result.ok();
  }
}
