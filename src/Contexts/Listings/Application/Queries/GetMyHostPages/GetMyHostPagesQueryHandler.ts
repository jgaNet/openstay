import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HostPageOwner, listingsShownOn } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { MyHostPageView } from '@Contexts/Listings/Domain/HostPage/HostPageReadModels';
import { IHostPageQueries } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * The pages the signed-in account may change (the direct-channel storm): its own, then those of the organisations it owns or
 * manages, read from Accounts through Collaborators when the query runs (ADR 27). Each says whether its owner picked yet, the
 * listings picked, and the ones the page shows now. A viewer of an organisation changes nothing, so its page is not among them.
 */
export class GetMyHostPagesQueryHandler extends QueryHandler<IHostPageQueries, void, IResult<MyHostPageView[]>> {
  constructor(
    queries: IHostPageQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<MyHostPageView[]>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const owners: HostPageOwner[] = [
      { kind: 'account', id: by.data.value },
      ...(await this.collaborators.organisationIdsManagedBy(by.data.value)).map(id => ({
        kind: 'organisation' as const,
        id,
      })),
    ];
    const pages = await this.queries.findByOwners(owners);
    return Result.ok(
      pages.map(page => ({
        id: page.id,
        name: page.name,
        owner: page.owner,
        picked: page.picked !== null,
        listingIds: page.picked ?? [],
        shownListingIds: listingsShownOn(page, page.listings).map(listing => listing.id),
      })),
    );
  }
}
