import { Currency } from '@SharedKernel/Domain/Money';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { Country } from '@Contexts/Listings/Domain/Listing/Country';
import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { checkDescriptionText } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { Rooms } from '@Contexts/Listings/Domain/Listing/Rooms';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { DraftListingCommandEvent } from './DraftListingCommandEvent';

/**
 * Drafts a listing for the signed-in host. Only an account the Accounts context calls a host may do it;
 * the place's rules are the description's, and the answer is the new listing's id. The listing is written in the language asked
 * for, or else in the one the host reads in.
 */
export class DraftListingCommandHandler extends CommandHandler<DraftListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: DraftListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Listings');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const description = ListingDescription.create(payload);
    if (description.isFailure()) return description;

    const country = payload.country === undefined ? Result.ok(Country.unset()) : Country.create(payload.country);
    if (country.isFailure()) return country;

    const currency = payload.currency === undefined ? Result.ok(Currency.default()) : Currency.create(payload.currency);
    if (currency.isFailure()) return currency;

    const text = payload.description === undefined ? Result.ok('') : checkDescriptionText(payload.description);
    if (text.isFailure()) return text;

    const rooms = Rooms.create(payload);
    if (rooms.isFailure()) return rooms;

    const language = Language.create(payload.defaultLanguage ?? (await this.hosts.languageOf(hostId.data.value)));
    // The account's own language is a tag Accounts checked; one Listings would not take leaves the listing in the default.
    if (language.isFailure() && payload.defaultLanguage !== undefined) return language;

    const listing = Listing.create({
      hostId: hostId.data,
      description: description.data,
      country: country.data,
      currency: currency.data,
      language: language.isSuccess() ? language.data : Language.default(),
      text: text.data,
      rooms: rooms.data,
    });

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: listing._id.value });
  }
}
