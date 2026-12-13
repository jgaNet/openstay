import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { DEFAULT_CURRENCY, tell } from '@Contexts/Distribution/Application/Telling';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/**
 * The reaction to Booking's word of a stay booked and confirmed at once (ADR 151): when the listing is a unit of a room type (RoomTypes) of an establishment connected
 * to a channel manager, the booking is told to it as a new reservation of the unit's type, prepaid through Port Ouvert (ReservationTold),
 * or noted as not told, with why. A booking of a unit of no connected establishment is ignored; one already told is told once.
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly roomTypes: IRoomTypes,
    private readonly channelManager: IChannelManager,
    private readonly failures: ITellingFailures,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, checkIn, checkOut, total } = event.payload;
    const unit = await this.roomTypes.typeOfUnit(listingId);
    if (!unit) return Result.ok();
    const connection = await this.connections.findByEstablishment(unit.establishmentId);
    if (!connection || !connection.awaits(bookingId)) return Result.ok();

    const at = this.clock();
    const booking = {
      bookingId,
      roomTypeId: unit.roomTypeId,
      checkIn,
      checkOut,
      total,
      currency: event.payload.currency ?? DEFAULT_CURRENCY,
    };
    const outcome = await tell(
      this.channelManager,
      this.failures,
      connection,
      'reservation',
      { status: 'new', ...booking },
      at,
      context,
    );
    if (outcome.isFailure()) return outcome;

    connection.tellReservation(booking, outcome.data, at);
    const saved = await this.connections.save(connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(connection, context);
    return Result.ok();
  }
}
