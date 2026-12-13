import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { RequestListingVerificationCommandEvent } from './RequestListingVerificationCommandEvent';

/**
 * Asks for the verification of a listing when its host, or a manager of its organisation, does (feature 106): the listing refuses a
 * kind of document missing, a request pending, a listing verified or archived; the request is made at Port Ouvert's time.
 */
export class RequestListingVerificationCommandHandler extends CommandHandler<RequestListingVerificationCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: RequestListingVerificationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const requested = listing.requestVerification(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      this.clock(),
    );
    if (requested.isFailure()) return requested;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, requestedAt: listing.verificationRequestedAt?.toISOString() ?? null });
  }
}
