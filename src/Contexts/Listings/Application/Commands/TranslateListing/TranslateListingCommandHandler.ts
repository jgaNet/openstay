import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { ListingTranslation } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { TranslateListingCommandEvent } from './TranslateListingCommandEvent';

/**
 * Writes the listing's title and description in a language, when its host or a manager of its organisation asks and it is not
 * archived. In the listing's default language they are the listing's own; in another, that language's text is replaced or
 * written. A language that is not a tag, a title that is not 1 to 100 characters, and a description over 5,000 are refused.
 */
export class TranslateListingCommandHandler extends CommandHandler<TranslateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: TranslateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const language = Language.create(payload.language);
    if (language.isFailure()) return language;
    const translation = ListingTranslation.create({
      language: language.data,
      title: payload.title,
      description: payload.description,
    });
    if (translation.isFailure()) return translation;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const written = listing.translate(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      translation.data,
    );
    if (written.isFailure()) return written;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
