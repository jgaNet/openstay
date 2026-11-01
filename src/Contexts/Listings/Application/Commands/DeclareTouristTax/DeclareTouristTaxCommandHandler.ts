import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';

/**
 * The host of a listing declares its tourist tax: the amount is checked, then the listing is saved with the tax
 * it now has. The tax is a term of the listing, so a quote already given keeps the tax it was given with.
 */
export class DeclareTouristTaxCommandHandler extends CommandHandler<DeclareTouristTaxCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: DeclareTouristTaxCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const tax = TouristTax.from({ perGuestPerNight: event.payload.perGuestPerNight });
    if (tax.isFailure()) return tax;

    const listing = loaded.data;
    const declared = listing.declareTouristTax(tax.data);
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
