import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { InvoiceAwaitingHostIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';

import { InvoiceAwaitingHostEvent } from '@Contexts/Payments/Domain/Invoice/InvoiceEvents';

/** Tells Notifications, in Payments' own words, that an invoice waits for its host's invoicing details: the host is told (ADR 149). */
export class InvoiceAwaitingHostHandler extends EventHandler<InvoiceAwaitingHostEvent> {
  async execute(event: InvoiceAwaitingHostEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      InvoiceAwaitingHostIntegrationEvent.set({
        invoiceId: event.payload.invoiceId,
        bookingId: event.payload.bookingId,
        hostId: event.payload.hostId,
        travellerId: event.payload.travellerId,
      }),
      context,
    );
    return Result.ok();
  }
}
