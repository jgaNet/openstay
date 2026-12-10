import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { MonthlyDonationLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

/**
 * Payments' word that the provider gave up a monthly donation: it lapses, or is abandoned if its first month was never paid, unless its
 * donor already stopped it (ADR 139).
 */
export class MonthlyDonationLapsedIntegrationEventHandler extends EventHandler<MonthlyDonationLapsedIntegrationEvent> {
  constructor(
    private readonly monthlyDonations: IMonthlyDonationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: MonthlyDonationLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const monthly = await this.monthlyDonations.findById(event.payload.monthlyDonationId);
    if (!monthly) return Result.ok();

    monthly.lapse({ at: this.clock() });
    const saved = await this.monthlyDonations.save(monthly);
    if (saved.isFailure()) return saved;

    publishDomainEvents(monthly, context);
    return Result.ok();
  }
}
