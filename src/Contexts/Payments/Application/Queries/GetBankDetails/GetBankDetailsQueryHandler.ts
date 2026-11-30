import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IListingVerification } from '@Contexts/Payments/Application/Ports/IListingVerification';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { HostBankDetailsView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsQueries';

/**
 * A host reads the bank details they are paid on directly; while they have none, there is nothing to read (ADR 72). The read says whether
 * their travellers are offered the direct transfer: true when at least one of the host's listings is verified (ADR 73), asked of Listings
 * through `IListingVerification`, and the reason when it is not (feature trusted-direct-transfer).
 */
export class GetBankDetailsQueryHandler extends QueryHandler<IBankDetailsQueries, void, IResult<HostBankDetailsView>> {
  constructor(
    queries: IBankDetailsQueries,
    private readonly hosts: IHosts,
    private readonly listingVerification: IListingVerification,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<HostBankDetailsView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.fail(hostId.error);

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findViewByHost(hostId.data.value);
    if (!view) return Result.fail(new NotFoundException('Payments', 'The host has no bank details'));

    const offered = await this.listingVerification.hasVerifiedListing(hostId.data.value);
    return Result.ok({
      ...view,
      directTransferOffered: offered,
      directTransferReason: offered ? null : 'no-verified-listing',
    });
  }
}
