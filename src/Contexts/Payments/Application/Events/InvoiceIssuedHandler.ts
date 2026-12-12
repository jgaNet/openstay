import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { InvoiceIssuedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';

import { InvoiceIssuedEvent } from '@Contexts/Payments/Domain/Invoice/InvoiceEvents';

/** Tells Notifications, in Payments' own words, that an invoice was issued: the traveller who asked for it is told (ADR 149). */
export class InvoiceIssuedHandler extends EventHandler<InvoiceIssuedEvent> {
  async execute(event: InvoiceIssuedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      InvoiceIssuedIntegrationEvent.set({
        invoiceId: event.payload.invoiceId,
        bookingId: event.payload.bookingId,
        hostId: event.payload.hostId,
        travellerId: event.payload.travellerId,
        number: event.payload.number,
      }),
      context,
    );
    return Result.ok();
  }
}
