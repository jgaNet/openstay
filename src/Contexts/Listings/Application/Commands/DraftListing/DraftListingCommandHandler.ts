import { Currency } from '@SharedKernel/Domain/Money';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { Country } from '@Contexts/Listings/Domain/Listing/Country';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { DraftListingCommandEvent } from './DraftListingCommandEvent';

/**
 * Drafts a listing for the signed-in host. Only an account the Accounts context calls a host may do it;
 * the place's rules are the description's, and the answer is the new listing's id.
 */
export class DraftListingCommandHandler extends CommandHandler<DraftListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: DraftListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Listings');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const description = ListingDescription.create(payload);
    if (description.isFailure()) return description;

    const country = payload.country === undefined ? Result.ok(Country.unset()) : Country.create(payload.country);
    if (country.isFailure()) return country;

    const currency = payload.currency === undefined ? Result.ok(Currency.default()) : Currency.create(payload.currency);
    if (currency.isFailure()) return currency;

    const listing = Listing.create({
      hostId: hostId.data,
      description: description.data,
      country: country.data,
      currency: currency.data,
    });

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: listing._id.value });
  }
}
