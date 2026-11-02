import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ExtraGuestFeeEvents';

/** Tells other contexts, in the published language, that a listing's extra-guest fee was set; Pricing knows nothing of who listens. */
export class ExtraGuestFeeSetHandler extends EventHandler<ExtraGuestFeeSetEvent> {
  async execute(event: ExtraGuestFeeSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, fromGuests, perGuestPerNight } = event.payload;
    publishIntegrationEvent(ExtraGuestFeeSetIntegrationEvent.set({ listingId, fromGuests, perGuestPerNight }), context);
    return Result.ok();
  }
}
