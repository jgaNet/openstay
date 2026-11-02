import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { NightlyPricesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { NightlyPricesSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/NightlyPricesEvents';

/** Tells other contexts, in the published language, that a host set the nightly price of many nights; Pricing knows nothing of who listens. */
export class NightlyPricesSetHandler extends EventHandler<NightlyPricesSetEvent> {
  async execute(event: NightlyPricesSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, prices } = event.payload;
    publishIntegrationEvent(NightlyPricesSetIntegrationEvent.set({ listingId, prices }), context);
    return Result.ok();
  }
}
