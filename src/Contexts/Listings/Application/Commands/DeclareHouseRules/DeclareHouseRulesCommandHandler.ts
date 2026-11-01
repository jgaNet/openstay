import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';

/** The host of a listing declares its house rules: the times are checked, then saved with what changed. */
export class DeclareHouseRulesCommandHandler extends CommandHandler<DeclareHouseRulesCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: DeclareHouseRulesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const { pets, smoking, events, checkInFrom, checkOutBefore } = event.payload;
    const houseRules = HouseRules.from({ pets, smoking, events, checkInFrom, checkOutBefore });
    if (houseRules.isFailure()) return houseRules;

    const listing = loaded.data;
    const changed = listing.declareHouseRules(houseRules.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
