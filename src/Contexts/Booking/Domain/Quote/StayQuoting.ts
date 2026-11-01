import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { ITravellers } from '@Contexts/Booking/Domain/Quote/Ports/ITravellers';
import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

/**
 * Quoting a stay: a rule that needs facts other parts know — whether the caller is a traveller
 * (Accounts, through Travellers), the listing's terms today (Listings, through ListingTerms) and the
 * nights its calendar cannot give — asked through ports, then decided by `Quote.give()`.
 */
export class StayQuoting {
  constructor(
    private readonly travellers: ITravellers,
    private readonly listings: IListingTerms,
    private readonly calendars: ICalendars,
  ) {}

  async quote({
    traveller,
    listingId,
    checkIn,
    checkOut,
    guests,
    validFor,
    now,
  }: {
    traveller: Id;
    listingId: string;
    checkIn: string;
    checkOut: string;
    guests: unknown;
    validFor: number;
    now?: Date;
  }): Promise<IResult<Quote>> {
    if (!(await this.travellers.isTraveller(traveller.value))) {
      return Result.fail(new NotATraveller(traveller.value));
    }
    const listing = await this.listings.of(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { listingId }));

    const stay = Stay.create(checkIn, checkOut);
    if (stay.isFailure()) return stay;
    const takenNights = await this.calendars.takenAmong(listing.id, stay.data.nights);
    return Quote.give({ traveller, listing, stay: stay.data, guests, takenNights, validFor, now });
  }
}
