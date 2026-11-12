import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';
import { Clock } from '@SharedKernel/Application/Clock';

import { PublishListingCommandEvent } from './PublishListingCommandEvent';

/** Makes a draft or a suspended listing bookable, when its host asks. */
export class PublishListingCommandHandler extends CommandHandler<PublishListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly cityRegistrations: ICityRegistrations,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PublishListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const rule = CityRegistrationRule.create(
      await this.cityRegistrations.registrationOf(listing.description.value.city),
    );
    if (rule.isFailure()) return rule;

    const published = listing.publish(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      rule.data,
      this.clock(),
    );
    if (published.isFailure()) return published;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
