import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { tell } from '@Contexts/Distribution/Application/Telling';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/**
 * The reaction to Booking's word that a confirmed booking was not paid in time and lapsed (ADR 151): a booking told to a channel manager has its cancellation told, as a cancelled
 * reservation (ReservationCancellationTold), or noted as not told, with why. A booking never told, or cancelled already, is ignored.
 */
export class BookingLapsedIntegrationEventHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly channelManager: IChannelManager,
    private readonly failures: ITellingFailures,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId } = event.payload;
    const connection = await this.connections.findByReservation(bookingId);
    const reservation = connection?.reservationOf(bookingId);
    if (!connection || !reservation || connection.status === 'disconnected' || !connection.cancels(bookingId)) {
      return Result.ok();
    }

    const at = this.clock();
    const { roomTypeId, checkIn, checkOut, total, currency } = reservation;
    const outcome = await tell(
      this.channelManager,
      this.failures,
      connection,
      'cancellation',
      { status: 'cancelled', bookingId, roomTypeId, checkIn, checkOut, total, currency },
      at,
      context,
    );
    if (outcome.isFailure()) return outcome;

    connection.tellCancellation(bookingId, outcome.data, at);
    const saved = await this.connections.save(connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(connection, context);
    return Result.ok();
  }
}
