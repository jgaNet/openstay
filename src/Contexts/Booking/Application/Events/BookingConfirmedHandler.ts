import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it is confirmed at once into Booking's published language, which other
 * contexts read, with the listing's time zone, in which its host reads the deadline of the payment (ADR 165); a listing that cannot
 * be read leaves it unknown. It runs in a transaction of its own, and the integration event is durable with it (ADR 12).
 */
export class BookingConfirmedHandler extends EventHandler<BookingConfirmedEvent> {
  constructor(private readonly listings: IListingTerms) {
    super();
  }

  async execute(event: BookingConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const timeZone = await this.listings.timeZoneOf(event.payload.listingId);
    publishIntegrationEvent(BookingConfirmedIntegrationEvent.set({ ...event.payload, timeZone }), context);
    return Result.ok();
  }
}
