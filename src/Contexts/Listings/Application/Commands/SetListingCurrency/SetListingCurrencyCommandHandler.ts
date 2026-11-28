import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Currency } from '@SharedKernel/Domain/Money';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingCommitments } from '@Contexts/Listings/Application/Ports/IListingCommitments';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetListingCurrencyCommandEvent } from './SetListingCurrencyCommandEvent';

/**
 * Sets the currency a listing is priced in, when its host or a manager of its organisation asks and it is not archived. Whether
 * the listing has a booking or a quote still valid at the clock's now is asked of Booking, and the listing refuses the change
 * when it has (ADR 86).
 */
export class SetListingCurrencyCommandHandler extends CommandHandler<SetListingCurrencyCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly commitments: IListingCommitments,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetListingCurrencyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const currency = Currency.create(payload.currency);
    if (currency.isFailure()) return currency;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setCurrency(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      currency.data,
      await this.commitments.isCommitted(listing._id.value, this.clock()),
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
