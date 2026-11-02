import { EventHandler } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ExtraGuestFeeSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { IExtraGuestFeeCopies } from '@Contexts/Listings/Domain/Listing/Ports/IExtraGuestFeeCopies';

/**
 * Anti-corruption handler: a fee Pricing set for a listing is kept here as Listings' copy, for its own page. The reaction
 * runs in its own transaction, so the copy is written or not at all.
 */
export class ExtraGuestFeeSetIntegrationEventHandler extends EventHandler<ExtraGuestFeeSetIntegrationEvent> {
  constructor(private readonly copies: IExtraGuestFeeCopies) {
    super();
  }

  async execute(event: ExtraGuestFeeSetIntegrationEvent): Promise<IResult<unknown>> {
    const { listingId, fromGuests, perGuestPerNight } = event.payload;
    return this.copies.record(listingId, { fromGuests, perGuestPerNight });
  }
}
