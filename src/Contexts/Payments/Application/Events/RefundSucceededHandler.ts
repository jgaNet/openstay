import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { nextInvoiceSequence } from '@Contexts/Payments/Application/Invoices/InvoiceSequenceOf';
import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';
import { IInvoiceRepository } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceRepository';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';
import { RefundSucceededEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * A refund that succeeds on an invoiced stay is a credit note against its invoice, in the host's sequence (traveller invoices): issued at
 * once when the invoice is, waiting with it while it waits. The invoice itself never changes. A stay with no invoice yet has nothing to
 * credit: the refund is credited when the invoice is asked for. One credit note per refund, however often the fact is heard.
 */
export class RefundSucceededHandler extends EventHandler<RefundSucceededEvent> {
  constructor(
    private readonly invoices: IInvoiceRepository,
    private readonly details: IInvoicingDetailsRepository,
    private readonly numbers: IInvoiceNumbers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: RefundSucceededEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, refundId, amount } = event.payload;
    const invoice = await this.invoices.findInvoiceByBooking(bookingId);
    if (!invoice || (await this.invoices.hasCreditNoteFor(refundId))) return Result.ok();

    const at = this.clock();
    const declared = invoice.status === 'issued' ? await this.details.findByHost(invoice.hostId) : null;
    const note = invoice.creditFor({
      refundId,
      amount,
      seller: declared ? declared.seller : null,
      sequence: declared ? await nextInvoiceSequence(this.numbers, invoice.hostId, at) : null,
      at,
    });
    const saved = await this.invoices.save(note);
    if (saved.isFailure()) return saved;
    publishDomainEvents(note, context);
    return Result.ok();
  }
}
