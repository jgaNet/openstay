import { IResult, Result } from '@Architecture/Domain';

import { IListingTerms, PublishedSearch } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { ListingTerms } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { UnknownAmenity } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { IPublishedListings } from '@Contexts/Listings/Domain/Ports/IPublishedListings';
import { ITermsOfListings, TermsOfListing } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

/**
 * ListingTerms answered from Listings' read ports: the listings come in the order Listings answers them, which is the
 * order the port states (ADR 4), and are translated into Booking's words here.
 */
export class ListingsAsTerms implements IListingTerms {
  constructor(
    private listings: IPublishedListings,
    private termsOf: ITermsOfListings,
  ) {}

  async findPublished({
    city,
    area,
    guests,
    maxPrice,
    amenities,
    pets,
  }: PublishedSearch): Promise<IResult<FoundListing[]>> {
    // The list of amenities is Listings' own: a name it does not know is refused here, once, in Listings' words.
    if (Amenities.create({ amenities: [...amenities] }).isFailure()) return Result.fail(new UnknownAmenity());

    const rows = await this.listings.findPublished({
      city,
      area,
      guests,
      filter: { maxNightlyPrice: maxPrice, amenities, pets },
    });
    return Result.ok(
      rows.map(row => ({
        id: row.id,
        hostId: row.hostId,
        title: row.title,
        city: row.city,
        capacity: row.capacity,
        nightlyPrice: row.nightlyPrice,
        cleaningFee: row.cleaningFee,
        cancellationPolicy: row.cancellationPolicy,
        status: row.status,
        minNights: row.minNights,
        maxNights: row.maxNights,
        bookingWindow: { ...row.bookingWindow },
        arrivalDays: { checkInDays: [...row.arrivalDays.checkInDays], checkOutDays: [...row.arrivalDays.checkOutDays] },
      })),
    );
  }

  async findListing(id: string, nights: string[] = []): Promise<ListingTerms | null> {
    const row = await this.termsOf.findTerms(id, nights);
    return row ? toTerms(row) : null;
  }

  async findOfHost(hostId: string): Promise<ListingTerms[]> {
    return (await this.termsOf.findOfHost(hostId)).map(toTerms);
  }
}

function toTerms(row: TermsOfListing): ListingTerms {
  return {
    id: row.id,
    hostId: row.hostId,
    organisationId: row.organisationId,
    status: row.status,
    capacity: row.capacity,
    nightlyPrice: row.nightlyPrice,
    nightPrices: row.nightPrices.map(night => ({ ...night })),
    cleaningFee: row.cleaningFee,
    cancellationPolicy: row.cancellationPolicy,
    touristTax: row.touristTax,
    minNights: row.minNights,
    maxNights: row.maxNights,
    houseRules: { ...row.houseRules },
    bookingMode: row.bookingMode,
    discounts: { ...row.discounts },
    bookingWindow: { ...row.bookingWindow },
    arrivalDays: { checkInDays: [...row.arrivalDays.checkInDays], checkOutDays: [...row.arrivalDays.checkOutDays] },
  };
}
