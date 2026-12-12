import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { InvoiceDocumentView } from '@Contexts/Payments/Domain/Invoice/InvoiceReadModels';
import { IInvoiceQueries } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A host lists the invoices and credit notes issued in their name, the most recent first (traveller invoices). Only a host has them. */
export class GetIssuedInvoicesQueryHandler extends QueryHandler<IInvoiceQueries, void, IResult<InvoiceDocumentView[]>> {
  constructor(
    queries: IInvoiceQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<InvoiceDocumentView[]>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;
    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());
    return Result.ok(await this.queries.findIssuedByHost(hostId.data.value));
  }
}
