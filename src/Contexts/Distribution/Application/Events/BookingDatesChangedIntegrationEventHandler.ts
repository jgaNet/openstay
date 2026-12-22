import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { Telling, askTelling, toldAsAsked } from '@Contexts/Distribution/Application/Telling';
import { DAY_MS, dayOf, parseDay } from '@Contexts/Distribution/Domain/Night';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/** The stay a change tells: its dates and its total. */
type Stay = { checkIn: string; checkOut: string; total: number };

/**
 * The reaction to Booking's word that a confirmed booking moved to other dates (ADR 151): a booking told to a channel manager has its
 * change told, as a modified reservation (ReservationChangeTold), or noted as not told, with why. A booking never told is ignored.
 * Booking's fact names the new stay's first night, its day of departure and its total; a fact published before the day of departure was
 * added to it names none, and the stay told then keeps the length it had when it was told.
 * Whatever it tells is told before the reaction's transaction opens, and noted in it (ADR 205).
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

  /** The change to tell, read now: for a reservation told to a connection still connected, when the stay changes. */
  async #telling(event: BookingDatesChangedIntegrationEvent): Promise<{ telling: Telling; stay: Stay } | null> {
    const { bookingId, checkIn, total } = event.payload;
    const told = event.payload.checkOut;
    const connection = await this.connections.findByReservation(bookingId);
    const reservation = connection?.reservationOf(bookingId);
    if (!connection || !reservation || connection.status === 'disconnected') return null;

    const checkOut = told ?? sameLength(reservation.checkIn, reservation.checkOut, checkIn);
    const stay = { checkIn, checkOut, total };
    if (!connection.changes(bookingId, stay)) return null;
    return {
      telling: {
        connection,
        subject: 'change',
        message: {
          status: 'modified',
          bookingId,
          roomTypeId: reservation.roomTypeId,
          ...stay,
          currency: reservation.currency,
        },
      },
      stay,
    };
  }

  protected override async ask(
    event: BookingDatesChangedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const read = await this.#telling(event);
    return askTelling(read?.telling ?? null, this.channelManager, this.failures, this.clock(), context);
  }

  async execute(event: BookingDatesChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const read = await this.#telling(event);
    if (!read) return Result.ok();
    const { telling, stay } = read;
    const told = toldAsAsked(telling, await this.answerOf(event, context), this.failures, context);
    if (told.isFailure()) return told;

    telling.connection.tellChange(event.payload.bookingId, stay, told.data.outcome, told.data.at);
    const saved = await this.connections.save(telling.connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(telling.connection, context);
    return Result.ok();
  }
}

/** The day a stay from `checkIn` ends when it keeps the length of the stay from `from` to `to`. */
function sameLength(from: string, to: string, checkIn: string): string {
  const nights = ((parseDay(to) as Date).getTime() - (parseDay(from) as Date).getTime()) / DAY_MS;
  return dayOf(new Date((parseDay(checkIn) as Date).getTime() + nights * DAY_MS));
}
