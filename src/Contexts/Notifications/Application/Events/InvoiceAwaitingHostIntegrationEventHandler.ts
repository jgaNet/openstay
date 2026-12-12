import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { InvoiceAwaitingHostIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';

import { InvoiceNoticeOwing } from '@Contexts/Notifications/Domain/InvoiceNotice/InvoiceNoticeOwing';

/**
 * The anti-corruption reaction to Payments' word that an invoice waits for its host's invoicing details: the host is owed the notice
 * that asks for them (ADR 149). Payments' payload is read here and nowhere else in this context.
 */
export class InvoiceAwaitingHostIntegrationEventHandler extends EventHandler<InvoiceAwaitingHostIntegrationEvent> {
  constructor(private readonly owing: InvoiceNoticeOwing) {
    super();
  }

  async execute(event: InvoiceAwaitingHostIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { invoiceId, hostId, bookingId } = event.payload;
    const owed = await this.owing.owe({
      id: `awaiting-${invoiceId}`,
      kind: 'invoice-awaiting-host',
      hostId,
      bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
