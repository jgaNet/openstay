import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { HostBookingPayload } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IDeliveries } from '@Contexts/Notifications/Application/Ports/IDeliveries';
import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeKind } from '@Contexts/Notifications/Domain/Delivery/Notice';
import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * Owes a host a notice of a booking the other context published (ADR 11). The reaction runs in its own transaction: the notice is
 * saved and its NoticeOwed fact is durable with it, or neither is. The notice's kind is the one the subscription names, so the same
 * handler serves a confirmed booking and a request. A booking owes its host one notice (ADR 14): the relay hands a fact out again
 * after a crash until its reaction has committed, and the bus's inbox does not outlive the process, so a notice already owed for
 * the booking means the fact was handled; the table refuses a second one as well.
 */
export class OweNoticeHandler extends EventHandler<IntegrationEvent<HostBookingPayload>> {
  constructor(
    private deliveries: IDeliveries,
    private kind: NoticeKind,
  ) {
    super();
  }

  async execute(event: IntegrationEvent<HostBookingPayload>, context: ExecutionContext): Promise<IResult<unknown>> {
    if (await this.deliveries.hasNoticeFor(event.payload.bookingId)) return Result.ok();
    const delivery = Delivery.owe({
      kind: this.kind,
      hostId: event.payload.hostId,
      bookingId: event.payload.bookingId,
    });
    const saved = await this.deliveries.save(delivery);
    if (saved.isFailure()) return Result.fail(saved.error);

    publishDomainEvents(delivery, context);
    return Result.ok();
  }
}
