import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { LastMinuteDiscountSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { LastMinuteDiscountSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/LastMinuteDiscountEvents';

/** Tells other contexts, in the published language, that a listing's last-minute discount was set; Pricing knows nothing of who listens. */
export class LastMinuteDiscountSetHandler extends EventHandler<LastMinuteDiscountSetEvent> {
  async execute(event: LastMinuteDiscountSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, withinDays, percent } = event.payload;
    publishIntegrationEvent(LastMinuteDiscountSetIntegrationEvent.set({ listingId, withinDays, percent }), context);
    return Result.ok();
  }
}
