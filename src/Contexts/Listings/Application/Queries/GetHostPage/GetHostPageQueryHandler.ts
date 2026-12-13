import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { listingsShownOn } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageView } from '@Contexts/Listings/Domain/HostPage/HostPageReadModels';
import { IHostPageQueries } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { IListingRatings } from '@Contexts/Listings/Application/Ports/IListingRatings';

/**
 * A page as anyone reads it, signed in or not, at /h/{name} (the direct-channel storm): its name, its owner's public name, and the
 * listings it shows, decided at the read (`listingsShownOn`), each as a card like the search's — with its rating as of the clock's
 * day, from Reviews (ADR 61). The owner's public name is what Port Ouvert already shows of it to anyone: an organisation's name, and
 * for an account the legal name it declared as a trader, `null` while it is private (request 78). Nothing else of the owner is
 * read. A name no page has is not found, as any other read.
 */
export class GetHostPageQueryHandler extends QueryHandler<IHostPageQueries, { name: string }, IResult<HostPageView>> {
  constructor(
    queries: IHostPageQueries,
    private readonly collaborators: ICollaborators,
    private readonly hosts: IHosts,
    private readonly ratings: IListingRatings,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ name }: { name: string }, _: ExecutionContext): Promise<IResult<HostPageView>> {
    const page = await this.queries.findByName(name);
    if (!page) return Result.fail(new NotFoundException('Listings', 'Page not found'));

    const shown = listingsShownOn(page, page.listings);
    const ratings = await this.ratings.findRatings(
      shown.map(listing => listing.id),
      dayOf(this.clock()),
    );
    const ownerName =
      page.owner.kind === 'organisation'
        ? await this.collaborators.organisationName(page.owner.id)
        : ((await this.hosts.traderOf(page.owner.id))?.legalName ?? null);

    return Result.ok({
      name: page.name,
      ownerName,
      listings: shown.map(listing => {
        const rating = ratings.get(listing.id);
        return {
          id: listing.id,
          title: listing.title,
          city: listing.city,
          coverPhoto: listing.coverPhoto,
          nightlyPrice: listing.nightlyPrice,
          currency: listing.currency,
          free: listing.free,
          rating: rating ? { overall: rating.overall, count: rating.count } : null,
        };
      }),
    });
  }
}
