import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { TransferContestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that the host side contested a proof of transfer (feature 73): the booking's lapse
 * resumes under its original deadline, and a booking past it lapses at the next sweep. A booking that is not there is nothing to resume.
 */
export class TransferContestedIntegrationEventHandler extends EventHandler<TransferContestedIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TransferContestedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.resumeLapse(event.payload.proofId, this.clock());
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
