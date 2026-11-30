import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeDescribedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { ListingTranslation } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Hotels' word that a room type was described again (the room-type-description storm): each unit listing it names is
 * described as its host would describe it, acting as the listing's host, as the other reactions to Hotels act. DescribeListing's way
 * gives it the type's name as its title and the type's capacity, keeping its own city, nightly price, cleaning fee and cancellation
 * policy (ListingDescribed); TranslateListing's way writes the type's name and description in the listing's default language, as the
 * UnitsAdded reaction wrote them (ListingTranslated). A listing that is not there or is archived is skipped; a unit whose words already
 * are the type's records nothing, so the same fact delivered twice changes nothing. Everything is saved in the reaction's transaction.
 */
export class RoomTypeDescribedIntegrationEventHandler extends EventHandler<RoomTypeDescribedIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: RoomTypeDescribedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { unitIds, name, description, capacity } = event.payload;

    for (const unitId of unitIds) {
      const listing = await this.listings.findById(unitId);
      if (!listing || listing.status === ListingStatus.ARCHIVED) continue;
      const asHost = { id: listing.hostId, managesOrganisation: false };

      const described = ListingDescription.create({ ...listing.description.value, title: name, capacity });
      if (described.isFailure()) return described;
      const text = ListingTranslation.create({ language: listing.defaultLanguage, title: name, description });
      if (text.isFailure()) return text;
      const sameDescription = listing.description.equals(described.data);
      const sameText =
        listing.description.value.title === text.data.title && listing.descriptionText === text.data.description;
      if (sameDescription && sameText) continue;

      if (!sameDescription) {
        const done = listing.describe(asHost, described.data);
        if (done.isFailure()) return done;
      }
      if (!sameText) {
        const written = listing.translate(asHost, text.data);
        if (written.isFailure()) return written;
      }

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }
    return Result.ok();
  }
}
