import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { BankDetailsView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsQueries';

/** A host reads the bank details they are paid on directly; while they have none, there is nothing to read (ADR 72). */
export class GetBankDetailsQueryHandler extends QueryHandler<IBankDetailsQueries, void, IResult<BankDetailsView>> {
  constructor(
    queries: IBankDetailsQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<BankDetailsView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findViewByHost(hostId.data.value);
    return view ? Result.ok(view) : Result.fail(new NotFoundException('Payments', 'The host has no bank details'));
  }
}
