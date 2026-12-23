import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingToModerate } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { SuspendedBy } from '@Contexts/Listings/Domain/Listing/SuspendedBy';
import {
  digestOfReinstatement,
  digestOfVerificationRequest,
} from '@Contexts/Listings/Domain/Listing/ModeratedListingDigest';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { verificationsPage } from '@Contexts/Listings/Application/ListingPages';

export type GetListingToModerateQuery = { listingId: string };

/**
 * A listing as an administrator decides on it (ADR 117), whatever its status, a suspended one included: its status, its
 * verification, the digest an approval of a decision on its pending request binds, the digest an approval of its reinstatement
 * binds when moderation suspended it, and the page where the documents of its request are read. Only an administrator reads it.
 */
export class GetListingToModerateQueryHandler extends QueryHandler<
  IListingQueries,
  GetListingToModerateQuery,
  IResult<ListingToModerate>
> {
  constructor(
    queries: IListingQueries,
    private readonly administrators: IAdministrators,
    private readonly site: string = '',
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reads a listing to moderate'));
    }
    return Result.ok();
  }

  async execute(
    { listingId }: GetListingToModerateQuery,
    _context: ExecutionContext,
  ): Promise<IResult<ListingToModerate>> {
    const listing = await this.queries.findView(listingId);
    const verification = listing ? await this.queries.findVerification(listingId) : null;
    if (!listing || !verification) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const suspendedByModeration =
      listing.status === ListingStatus.SUSPENDED && listing.suspendedBy === SuspendedBy.MODERATION;
    return Result.ok({
      listingId: listing.id,
      title: listing.title,
      hostId: listing.hostId,
      status: listing.status,
      verification,
      verificationDigest:
        verification.status === 'pending'
          ? digestOfVerificationRequest({
              id: listing.id,
              verificationRequestedAt: verification.requestedAt,
              documentIds: verification.documents.map(each => each.id),
            })
          : null,
      reinstatementDigest: suspendedByModeration
        ? digestOfReinstatement({ id: listing.id, status: listing.status })
        : null,
      documentsPage: verificationsPage(this.site, listing.id),
    });
  }
}
