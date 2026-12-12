import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { DEFAULT_VAT_MENTION } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';
import { InvoicingDetailsView } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsReadModels';
import { IInvoicingDetailsQueries } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/**
 * A host reads the details their invoices are issued under (traveller invoices); a host who has declared none reads `declared: false`,
 * with the VAT mention an invoice would carry by default. Only a host has them.
 */
export class GetInvoicingDetailsQueryHandler extends QueryHandler<
  IInvoicingDetailsQueries,
  void,
  IResult<InvoicingDetailsView>
> {
  constructor(
    queries: IInvoicingDetailsQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<InvoicingDetailsView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;
    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findViewByHost(hostId.data.value);
    return Result.ok(
      view ?? {
        declared: false,
        name: '',
        address: '',
        registrationNumber: null,
        vatNumber: null,
        vatMention: DEFAULT_VAT_MENTION,
      },
    );
  }
}
