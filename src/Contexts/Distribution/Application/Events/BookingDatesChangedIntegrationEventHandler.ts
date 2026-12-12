import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { tell } from '@Contexts/Distribution/Application/Telling';
import { DAY_MS, dayOf, parseDay } from '@Contexts/Distribution/Domain/Night';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/**
 * The reaction to Booking's word that a confirmed booking moved to other dates (ADR 149): a booking told to a channel manager has its
 * change told, as a modified reservation (ReservationChangeTold), or noted as not told, with why. A booking never told is ignored.
 * Booking's fact names the new stay's first night, its day of departure and its total; a fact published before the day of departure was
 * added to it names none, and the stay told then keeps the length it had when it was told.
 */
export class BookingDatesChangedIntegrationEventHandler extends EventHandler<BookingDatesChangedIntegrationEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly channelManager: IChannelManager,
    private readonly failures: ITellingFailures,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingDatesChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, checkIn, total } = event.payload;
    const told = event.payload.checkOut;
    const connection = await this.connections.findByReservation(bookingId);
    const reservation = connection?.reservationOf(bookingId);
    if (!connection || !reservation || connection.status === 'disconnected') return Result.ok();

    const checkOut = told ?? sameLength(reservation.checkIn, reservation.checkOut, checkIn);
    const stay = { checkIn, checkOut, total };
    if (!connection.changes(bookingId, stay)) return Result.ok();

    const at = this.clock();
    const outcome = await tell(
      this.channelManager,
      this.failures,
      connection,
      'change',
      { status: 'modified', bookingId, roomTypeId: reservation.roomTypeId, ...stay, currency: reservation.currency },
      at,
      context,
    );
    if (outcome.isFailure()) return outcome;

    connection.tellChange(bookingId, stay, outcome.data, at);
    const saved = await this.connections.save(connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(connection, context);
    return Result.ok();
  }
}

/** The day a stay from `checkIn` ends when it keeps the length of the stay from `from` to `to`. */
function sameLength(from: string, to: string, checkIn: string): string {
  const nights = ((parseDay(to) as Date).getTime() - (parseDay(from) as Date).getTime()) / DAY_MS;
  return dayOf(new Date((parseDay(checkIn) as Date).getTime() + nights * DAY_MS));
}
