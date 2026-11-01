import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host declares the house rules of a listing: the listing decides which times and values are allowed, and only its host
 * may declare them. A listing its caller cannot see does not exist. A quote given before keeps the rules it was given with (ADR 15).
 */
export class DeclareHouseRulesCommandHandler extends CommandHandler<DeclareHouseRulesCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: DeclareHouseRulesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const rules = HouseRules.create({
      pets: payload.pets,
      smoking: payload.smoking,
      events: payload.events,
      checkInFrom: payload.checkInFrom,
      checkOutBefore: payload.checkOutBefore,
    });
    if (rules.isFailure()) return rules;

    const declared = listing.declareHouseRules({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      rules: rules.data,
    });
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
