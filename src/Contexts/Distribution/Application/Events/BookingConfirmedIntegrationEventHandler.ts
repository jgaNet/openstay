import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { DEFAULT_CURRENCY, Telling, askTelling, toldAsAsked } from '@Contexts/Distribution/Application/Telling';
import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

type Booking = Parameters<Connection['tellReservation']>[0];

/**
 * The reaction to Booking's word of a stay booked and confirmed at once (ADR 151): when the listing is a unit of a room type (RoomTypes) of an establishment connected
 * to a channel manager, the booking is told to it as a new reservation of the unit's type, prepaid through Akoste (ReservationTold),
 * or noted as not told, with why. A booking of a unit of no connected establishment is ignored; one already told is told once.
 * Whatever it tells is told before the reaction's transaction opens, and noted in it (ADR 205).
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

  /** The reservation to tell, read now: for a unit of a connected establishment, while the booking is awaited. */
  async #telling(event: BookingConfirmedIntegrationEvent): Promise<{ telling: Telling; booking: Booking } | null> {
    const { bookingId, listingId, checkIn, checkOut, total } = event.payload;
    const unit = await this.roomTypes.typeOfUnit(listingId);
    if (!unit) return null;
    const connection = await this.connections.findByEstablishment(unit.establishmentId);
    if (!connection || !connection.awaits(bookingId)) return null;

    const booking = {
      bookingId,
      roomTypeId: unit.roomTypeId,
      checkIn,
      checkOut,
      total,
      currency: event.payload.currency ?? DEFAULT_CURRENCY,
    };
    return { telling: { connection, subject: 'reservation', message: { status: 'new', ...booking } }, booking };
  }

  protected override async ask(
    event: BookingConfirmedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const read = await this.#telling(event);
    return askTelling(read?.telling ?? null, this.channelManager, this.failures, this.clock(), context);
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const read = await this.#telling(event);
    if (!read) return Result.ok();
    const { telling, booking } = read;
    const told = toldAsAsked(telling, await this.answerOf(event, context), this.failures, context);
    if (told.isFailure()) return told;

    telling.connection.tellReservation(booking, told.data.outcome, told.data.at);
    const saved = await this.connections.save(telling.connection);
    if (saved.isFailure()) return saved;
    publishDomainEvents(telling.connection, context);
    return Result.ok();
  }
}
