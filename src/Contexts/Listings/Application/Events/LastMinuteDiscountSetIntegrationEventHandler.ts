import { EventHandler } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { LastMinuteDiscountSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { ILastMinuteDiscountCopies } from '@Contexts/Listings/Domain/Listing/Ports/ILastMinuteDiscountCopies';

/**
 * Anti-corruption handler: a last-minute discount Pricing set for a listing is kept here as Listings' copy, for its own page.
 * The reaction runs in its own transaction, so the copy is written or not at all.
 */
export class LastMinuteDiscountSetIntegrationEventHandler extends EventHandler<LastMinuteDiscountSetIntegrationEvent> {
  constructor(private readonly copies: ILastMinuteDiscountCopies) {
    super();
  }

  async execute(event: LastMinuteDiscountSetIntegrationEvent): Promise<IResult<unknown>> {
    const { listingId, withinDays, percent } = event.payload;
    return this.copies.record(listingId, { withinDays, percent });
  }
}
