import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { InvoiceIssuedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';

import { InvoiceNoticeOwing } from '@Contexts/Notifications/Domain/InvoiceNotice/InvoiceNoticeOwing';

/**
 * The anti-corruption reaction to Payments' word that an invoice was issued: the traveller who asked for it is owed the notice that it
 * is ready (ADR 149). Payments' payload is read here and nowhere else in this context.
 */
export class InvoiceIssuedIntegrationEventHandler extends EventHandler<InvoiceIssuedIntegrationEvent> {
  constructor(private readonly owing: InvoiceNoticeOwing) {
    super();
  }

  async execute(event: InvoiceIssuedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { invoiceId, travellerId, bookingId, number } = event.payload;
    const owed = await this.owing.owe({
      id: `issued-${invoiceId}`,
      kind: 'invoice-issued',
      accountId: travellerId,
      bookingId,
      number,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
