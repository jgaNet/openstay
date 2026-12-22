import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';
import { Clock } from '@SharedKernel/Application/Clock';
import { ITermsAcceptances } from '@Contexts/Listings/Application/Ports/ITermsAcceptances';
import { acceptedTerms } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';
import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfListing } from '@Contexts/Listings/Domain/Listing/ListingDigest';

import { PublishListingCommandEvent } from './PublishListingCommandEvent';

/**
 * Makes a draft or a suspended listing bookable, when its host asks. A publication asked for with an approval (ADR 100) uses it
 * before its transaction: the approval must be the caller's, granted, still valid, never used, for this operation and for the
 * listing's terms as they are now; a term changed since is a mismatch. A publication the command then refuses gives it back.
 */
export class PublishListingCommandHandler extends CommandHandler<PublishListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly cityRegistrations: ICityRegistrations,
    private readonly clock: Clock,
    private readonly termsAcceptances: ITermsAcceptances,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<PublishListingCommandEvent>,
  ): Promise<IOperation<PublishListingCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const listing = await this.listings.findById(payload.listingId);
    const digest = listing ? digestOfListing(listing.toSnapshot()) : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'PublishListing',
      { id: payload.listingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const published = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, published, this.clock());
    return published;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: PublishListingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: PublishListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    // The caller accepted the terms in force before publishing (request 98).
    const terms = acceptedTerms(await this.termsAcceptances.of(by.data.value));
    if (terms.isFailure()) return terms;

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
