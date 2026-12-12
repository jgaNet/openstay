import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { nextInvoiceSequence } from '@Contexts/Payments/Application/Invoices/InvoiceSequenceOf';
import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';
import { NoInvoiceToCorrect, NotTheStayTraveller } from '@Contexts/Payments/Domain/Invoice/InvoiceExceptions';
import { IInvoiceRepository } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceRepository';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';

import { CorrectInvoiceCommandEvent } from './CorrectInvoiceCommandEvent';

/**
 * The traveller of a stay corrects to whom its invoice is addressed (traveller invoices). An invoice that still waits for its host has
 * no number: it is addressed anew and nothing is issued. An issued invoice never changes: a credit note cancels what is left of it and a
 * new invoice, addressed anew and numbered after it, replaces it, under the details the host declares now; the replaced invoice stays
 * readable, marked by the one that replaced it.
 */
export class CorrectInvoiceCommandHandler extends CommandHandler<CorrectInvoiceCommandEvent> {
  constructor(
    private readonly invoices: IInvoiceRepository,
    private readonly details: IInvoicingDetailsRepository,
    private readonly numbers: IInvoiceNumbers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: CorrectInvoiceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const invoice = await this.invoices.findInvoiceByBooking(payload.bookingId);
    if (!invoice) return Result.fail(new NoInvoiceToCorrect());
    const { travellerId, hostId } = invoice.toSnapshot();
    if (travellerId !== by.data.value) return Result.fail(new NotTheStayTraveller());

    if (invoice.status === 'awaiting-host') {
      const readdressed = invoice.readdress(payload.billedTo);
      if (readdressed.isFailure()) return readdressed;
      const saved = await this.invoices.save(invoice);
      if (saved.isFailure()) return saved;
      return Result.ok({ invoiceId: invoice.id, status: invoice.status, number: null });
    }

    const declared = await this.details.findByHost(hostId);
    if (!declared) throw new Error(`Invoice ${invoice.id} is issued but its host declared no invoicing details`);
    const at = this.clock();
    const remaining = invoice.total - (await this.invoices.creditedTotalOf(invoice.id));
    const corrected = invoice.correctTo({
      billedTo: payload.billedTo,
      remaining,
      seller: declared.seller,
      noteSequence: await nextInvoiceSequence(this.numbers, hostId, at),
      invoiceSequence: await nextInvoiceSequence(this.numbers, hostId, at),
      at,
    });
    if (corrected.isFailure()) return corrected;
    const { note, replacement } = corrected.data;

    for (const document of [invoice, replacement, note]) {
      const saved = await this.invoices.save(document);
      if (saved.isFailure()) return saved;
    }
    this.publishDomainEvents(note, context);
    this.publishDomainEvents(replacement, context);

    const issued = replacement.toSnapshot();
    return Result.ok({ invoiceId: issued.id, status: issued.status, number: issued.number });
  }
}
