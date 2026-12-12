import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { nextInvoiceSequence } from '@Contexts/Payments/Application/Invoices/InvoiceSequenceOf';
import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';
import { IStayInvoiceLines } from '@Contexts/Payments/Application/Ports/IStayInvoiceLines';
import { Invoice } from '@Contexts/Payments/Domain/Invoice/Invoice';
import {
  FreeStayNotInvoiced,
  InvoiceAlreadyRequested,
  NotTheStayTraveller,
  StayNotPaid,
} from '@Contexts/Payments/Domain/Invoice/InvoiceExceptions';
import { InvoiceLine } from '@Contexts/Payments/Domain/Invoice/InvoiceReadModels';
import { IInvoiceRepository } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceRepository';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { RequestInvoiceCommandEvent } from './RequestInvoiceCommandEvent';

/** The line an invoice carries when the booking's lines no longer add up to what was paid (a stay moved to another total). */
export const STAY_LINE = 'Stay';

/**
 * The traveller of a paid stay asks for its invoice (traveller invoices). The stay is the host's sale: the invoice is issued in the
 * host's name, under the details they declared, numbered in their sequence for the year, from the lines the booking kept, for what the
 * traveller paid, all taxes included. A stay paid by card or declared paid directly is invoiced; a free stay is not; a stay has one
 * invoice. A host who has declared no details yet is waited for: the invoice records `InvoiceAwaitingHost`. A refund that already
 * succeeded is a credit note, issued (or waiting) with the invoice, so the invoice and its notes say what was kept.
 */
export class RequestInvoiceCommandHandler extends CommandHandler<RequestInvoiceCommandEvent> {
  constructor(
    private readonly invoices: IInvoiceRepository,
    private readonly details: IInvoicingDetailsRepository,
    private readonly payments: IPaymentRepository,
    private readonly stays: IStayInvoiceLines,
    private readonly numbers: IInvoiceNumbers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RequestInvoiceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const stay = await this.stays.stayInvoiceLines(payload.bookingId);
    if (!stay) return Result.fail(new NotFoundException('Payments', 'Booking not found'));
    if (stay.travellerId !== by.data.value) return Result.fail(new NotTheStayTraveller());
    if (stay.total === 0) return Result.fail(new FreeStayNotInvoiced());

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment || (payment.status !== 'paid' && payment.status !== 'declared')) return Result.fail(new StayNotPaid());
    if (payment.amount === 0) return Result.fail(new FreeStayNotInvoiced());
    if (await this.invoices.findInvoiceByBooking(payload.bookingId)) return Result.fail(new InvoiceAlreadyRequested());

    const at = this.clock();
    const hostId = payment.hostId ?? stay.hostId;
    const declared = await this.details.findByHost(hostId);
    const sum = stay.lines.reduce((total, line) => total + line.amount, 0);
    const lines: InvoiceLine[] = sum === payment.amount ? stay.lines : [{ label: STAY_LINE, amount: payment.amount }];

    const asked = Invoice.askFor({
      bookingId: payload.bookingId,
      hostId,
      travellerId: stay.travellerId,
      billedTo: payload.billedTo,
      stay: { checkIn: stay.checkIn, checkOut: stay.checkOut, guests: stay.guests },
      lines,
      total: payment.amount,
      currency: payment.currency,
      seller: declared ? declared.seller : null,
      sequence: declared ? await nextInvoiceSequence(this.numbers, hostId, at) : null,
      at,
    });
    if (asked.isFailure()) return asked;
    const invoice = asked.data;
    const saved = await this.invoices.save(invoice);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(invoice, context);

    for (const refund of payment.refunds.filter(each => each.status === 'refunded')) {
      const note = invoice.creditFor({
        refundId: refund.id,
        amount: refund.amount,
        seller: declared ? declared.seller : null,
        sequence: declared ? await nextInvoiceSequence(this.numbers, hostId, at) : null,
        at,
      });
      const noted = await this.invoices.save(note);
      if (noted.isFailure()) return noted;
      this.publishDomainEvents(note, context);
    }

    const issued = invoice.toSnapshot();
    return Result.ok({ invoiceId: issued.id, status: issued.status, number: issued.number });
  }
}
