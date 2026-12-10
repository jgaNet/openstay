import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { IPromotionCodes } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodes';
import { PromotionCodeExists } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { accessOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { ListingIsFree, NotYourListing } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

import { CreatePromotionCodeCommandEvent } from './CreatePromotionCodeCommandEvent';

/**
 * Creates a promotion code on a listing, when its host (or a manager of its organisation) asks. The name is unique on the listing:
 * a name it already has is refused, and so is a second writer of the same name, which the store refuses as well. The answer is the
 * id of the code.
 */
export class CreatePromotionCodeCommandHandler extends CommandHandler<CreatePromotionCodeCommandEvent> {
  constructor(
    private readonly codes: IPromotionCodes,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: CreatePromotionCodeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    const access = accessOf(facts, by.data);
    if (access.hostId.value !== by.data.value && !access.by.managesOrganisation) {
      return Result.fail(new NotYourListing());
    }
    // A listing hosted for free has no price for a code to discount (the free-hosting storm).
    if (access.free) return Result.fail(new ListingIsFree());

    const created = PromotionCode.create({
      listingId: payload.listingId,
      code: payload.code,
      percent: payload.percent,
      uses: payload.uses,
    });
    if (created.isFailure()) return created;

    const taken = await this.codes.findByListingAndCode(payload.listingId, created.data.code);
    if (taken) return Result.fail(new PromotionCodeExists(created.data.code));

    const saved = await this.codes.save(created.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(created.data, context);
    return Result.ok({ id: created.data._id.value });
  }
}
