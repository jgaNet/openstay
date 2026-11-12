import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { TransferProofSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that the traveller sent a proof of transfer (feature 73): the booking holds its lapse
 * while the host side checks, so that the lapse stays Booking's own rule. The proof keeps the id Payments gave it. A booking that is
 * not there is nothing to hold.
 */
export class TransferProofSentIntegrationEventHandler extends EventHandler<TransferProofSentIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TransferProofSentIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.holdLapse(event.payload.proofId, this.clock());
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
