import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IPromotionCodes } from '@Contexts/Pricing/Application/Ports/IPromotionCodes';
import { NotTheHost } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';
import { PromotionCodeTaken } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/**
 * A host creates a promotion code on a listing. Only the host, or a manager of the listing's organisation, may; a listing the caller has
 * no part in does not exist for them. A code's text is unique on its listing, in any case. The code's id is the operation's result.
 */
export class CreatePromotionCodeCommandHandler extends CommandHandler<CreatePromotionCodeCommandEvent> {
  constructor(
    private codes: IPromotionCodes,
    private hosts: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: CreatePromotionCodeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const role = await this.hosts.roleOn({ listingId: payload.listingId, accountId: caller.data.value });
    if (role === null) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    if (role === 'viewer') return Result.fail(new NotTheHost());

    const created = PromotionCode.create({
      listingId: payload.listingId,
      code: payload.code,
      percent: payload.percent,
      uses: payload.uses,
    });
    if (created.isFailure()) return created;

    const taken = await this.codes.findByCode({ listingId: payload.listingId, code: created.data.code });
    if (taken) return Result.fail(new PromotionCodeTaken());

    const saved = await this.codes.save(created.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(created.data, context);

    return Result.ok({ id: created.data._id.value });
  }
}
