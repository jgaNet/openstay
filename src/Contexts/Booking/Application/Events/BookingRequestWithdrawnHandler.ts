import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { BookingRequestWithdrawnEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a traveller's withdrawal records: the request is withdrawn, which Notifications tells its host of, and Trips
 * marks on the stage that held it (the withdraw-a-request storm).
 */
export class BookingRequestWithdrawnHandler extends EventHandler<BookingRequestWithdrawnEvent> {
  async execute(event: BookingRequestWithdrawnEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId, hostId, checkIn, checkOut, withdrawnAt } = event.payload;
    publishIntegrationEvent(
      BookingRequestWithdrawnIntegrationEvent.set({
        bookingId,
        listingId,
        travellerId,
        hostId,
        checkIn,
        checkOut,
        withdrawnAt,
      }),
      context,
    );
    return Result.ok();
  }
}
