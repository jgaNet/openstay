import { Id, IResult, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescriptionValue } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IHosts } from '@Contexts/Listings/Domain/Listing/Ports/IHosts';

/** Drafting a listing: a rule that needs a fact Accounts knows (is the account a host?), asked through a port. */
export class ListingDrafting {
  constructor(private readonly hosts: IHosts) {}

  async draft({
    hostId,
    description,
    now,
  }: {
    hostId: Id;
    description: { [K in keyof ListingDescriptionValue]: unknown };
    now?: Date;
  }): Promise<IResult<Listing>> {
    if (!(await this.hosts.isHost(hostId.value))) return Result.fail(new NotAHost(hostId.value));
    return Listing.draft({ hostId, description, now });
  }
}
