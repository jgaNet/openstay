import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { Telling, askTelling, toldAsAsked } from '@Contexts/Distribution/Application/Telling';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/**
 * The reaction to Booking's word that a confirmed booking was cancelled (ADR 151): a booking told to a channel manager has its cancellation told, as a cancelled
 * reservation (ReservationCancellationTold), or noted as not told, with why. A booking never told, or cancelled already, is ignored.
 * Whatever it tells is told before the reaction's transaction opens, and noted in it (ADR 205).
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly channelManager: IChannelManager,
    private readonly failures: ITellingFailures,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The cancellation to tell, read now: for a reservation told to a connection still connected, not cancelled yet. */
  async #telling(event: BookingCancelledIntegrationEvent): Promise<Telling | null> {
    const { bookingId } = event.payload;
    const connection = await this.connections.findByReservation(bookingId);
    const reservation = connection?.reservationOf(bookingId);
    if (!connection || !reservation || connection.status === 'disconnected' || !connection.cancels(bookingId))
      return null;

    const { roomTypeId, checkIn, checkOut, total, currency } = reservation;
    return {
      connection,
      subject: 'cancellation',
      message: { status: 'cancelled', bookingId, roomTypeId, checkIn, checkOut, total, currency },
    };
  }

  protected override async ask(
    event: BookingCancelledIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    return askTelling(await this.#telling(event), this.channelManager, this.failures, this.clock(), context);
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const telling = await this.#telling(event);
    if (!telling) return Result.ok();
    const told = toldAsAsked(telling, await this.answerOf(event, context), this.failures, context);
    if (told.isFailure()) return told;

    telling.connection.tellCancellation(event.payload.bookingId, told.data.outcome, told.data.at);
    const saved = await this.connections.save(telling.connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(telling.connection, context);
    return Result.ok();
  }
}
