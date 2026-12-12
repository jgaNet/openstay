import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { nextInvoiceSequence } from '@Contexts/Payments/Application/Invoices/InvoiceSequenceOf';
import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';
import { IInvoiceRepository } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceRepository';
import { InvoicingDetailsDeclaredEvent } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsEvents';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';

/**
 * Once a host has declared their invoicing details, the documents that waited for them are issued, in the order they were asked for:
 * each invoice, then the credit notes against it, numbered in the host's sequence for the year (traveller invoices). Hearing the fact
 * twice issues nothing twice: an issued document waits no more.
 */
export class InvoicingDetailsDeclaredHandler extends EventHandler<InvoicingDetailsDeclaredEvent> {
  constructor(
    private readonly invoices: IInvoiceRepository,
    private readonly details: IInvoicingDetailsRepository,
    private readonly numbers: IInvoiceNumbers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: InvoicingDetailsDeclaredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { hostId } = event.payload;
    const declared = await this.details.findByHost(hostId);
    if (!declared) return Result.ok();

    const at = this.clock();
    const awaiting = await this.invoices.findAwaitingByHost(hostId);
    for (const document of awaiting) {
      const sequence = await nextInvoiceSequence(this.numbers, hostId, at);
      if (document.kind === 'invoice') {
        document.issueWith(declared.seller, sequence, at);
      } else {
        document.issueNoteWith(declared.seller, sequence, at);
      }
      const saved = await this.invoices.save(document);
      if (saved.isFailure()) return saved;
      publishDomainEvents(document, context);
    }
    return Result.ok();
  }
}
