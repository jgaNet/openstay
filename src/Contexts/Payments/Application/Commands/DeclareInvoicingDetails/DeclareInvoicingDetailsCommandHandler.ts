import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { InvoicingDetails } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';
import { InvoicingDetailsView } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsReadModels';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

import { DeclareInvoicingDetailsCommandEvent } from './DeclareInvoicingDetailsCommandEvent';

/**
 * A host declares, or changes, the details their invoices are issued under (traveller invoices). Only a host sells a stay, so only a
 * host has them. The values are the aggregate's to refuse; the invoices that waited for the host are issued by the reaction to
 * `InvoicingDetailsDeclared`. The answer is the details as they are now kept.
 */
export class DeclareInvoicingDetailsCommandHandler extends CommandHandler<DeclareInvoicingDetailsCommandEvent> {
  constructor(
    private readonly details: IInvoicingDetailsRepository,
    private readonly hosts: IHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: DeclareInvoicingDetailsCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;
    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const given = { ...payload };
    const existing = await this.details.findByHost(hostId.data.value);
    let details: InvoicingDetails;
    if (existing) {
      const amended = existing.amend(given, this.clock());
      if (amended.isFailure()) return amended;
      details = existing;
    } else {
      const declared = InvoicingDetails.declareFor(hostId.data.value, given, this.clock());
      if (declared.isFailure()) return declared;
      details = declared.data;
    }

    const saved = await this.details.save(details);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(details, context);
    return Result.ok<InvoicingDetailsView>({ declared: true, ...details.seller });
  }
}
