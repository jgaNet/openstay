import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Pricing/Application/Ports/ICollaborators';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';
import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { PromotionCodeTaken } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { IPromotionCodeRepository } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeRepository';

/**
 * The host of a listing, or a manager of its organisation, creates a promotion code on it. Pricing asks Listings whose listing it is,
 * and Accounts whether the caller manages its organisation; a caller who is neither is refused, and a listing that does not exist
 * is not found. The code's fields are checked by the aggregate, and a spelling the listing already has is refused as taken.
 * It answers the new code's id (docs/adr/0045-promotion-codes.md).
 */
export class CreatePromotionCodeCommandHandler extends CommandHandler<CreatePromotionCodeCommandEvent> {
  constructor(
    private readonly codes: IPromotionCodeRepository,
    private readonly listings: IListingHosts,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: CreatePromotionCodeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const { id, code, percent, uses } = event.payload;
    const listing = await this.listings.hostOf(id);
    if (!listing) return Result.fail(new NotFoundException('Pricing', 'Listing not found', { id }));

    const allowed =
      listing.hostId === caller.data.value ||
      (listing.organisationId !== undefined &&
        (await this.collaborators.managesOrganisation(caller.data.value, listing.organisationId)));
    if (!allowed) return Result.fail(new ListingNotPriceable({ listingId: id }));

    const created = PromotionCode.create({ listingId: id, code, percent, uses });
    if (created.isFailure()) return created;

    if (await this.codes.findByCode(id, created.data.code)) {
      return Result.fail(new PromotionCodeTaken({ listingId: id, code: created.data.code }));
    }

    const saved = await this.codes.save(created.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(created.data, context);
    return Result.ok({ id: created.data.id.value });
  }
}
