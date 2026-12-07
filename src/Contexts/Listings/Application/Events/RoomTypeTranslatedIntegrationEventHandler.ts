import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeTranslatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { ListingTranslation } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/** Whether the listing already reads `translation` in its language: its own text in its default language, a translation otherwise. */
export function alreadyWritten(listing: Listing, translation: ListingTranslation): boolean {
  if (translation.language.equals(listing.defaultLanguage)) {
    return listing.description.value.title === translation.title && listing.descriptionText === translation.description;
  }
  return listing.translations.some(each => each.equals(translation));
}

/**
 * The reaction to Hotels' word that a room type was written in a language (the hotel-translations storm, ADR 126): each unit listing it
 * names is written in that language as its host would through TranslateListing, acting as the listing's host, as the other reactions to
 * Hotels act — the type's name as its title there, its description as its text; in the listing's default language they are its own
 * (ListingTranslated). A listing that is not there or is archived is skipped; a unit that already reads that text records nothing, so
 * the same fact delivered twice changes nothing. Everything is saved in the reaction's transaction.
 */
export class RoomTypeTranslatedIntegrationEventHandler extends EventHandler<RoomTypeTranslatedIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: RoomTypeTranslatedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { unitIds, name, description } = event.payload;
    const language = Language.create(event.payload.language);
    if (language.isFailure()) return language;
    const text = ListingTranslation.create({ language: language.data, title: name, description });
    if (text.isFailure()) return text;

    for (const unitId of unitIds) {
      const listing = await this.listings.findById(unitId);
      if (!listing || listing.status === ListingStatus.ARCHIVED) continue;
      if (alreadyWritten(listing, text.data)) continue;

      const written = listing.translate({ id: listing.hostId, managesOrganisation: false }, text.data);
      if (written.isFailure()) return written;
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }
    return Result.ok();
  }
}
