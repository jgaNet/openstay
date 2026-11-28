import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetListingDefaultLanguageCommandEvent } from './SetListingDefaultLanguageCommandEvent';

/**
 * Makes a language the listing's default, when its host or a manager of its organisation asks and it is not archived. The
 * language has to be one the listing has a text in; the former default's text stays as a translation in its language.
 */
export class SetListingDefaultLanguageCommandHandler extends CommandHandler<SetListingDefaultLanguageCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(
    { payload }: SetListingDefaultLanguageCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const language = Language.create(payload.language);
    if (language.isFailure()) return language;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setDefaultLanguage(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      language.data,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
