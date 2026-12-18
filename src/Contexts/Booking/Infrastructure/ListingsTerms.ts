import {
  ListingArrival,
  ListingTerms,
  IListingTerms,
  SearchPlace,
} from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFilters } from '@Contexts/Booking/Domain/Search/Search';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { instantIn } from '@Contexts/Listings/Domain/Listing/TimeZone';

/**
 * Answers Booking's ListingTerms port from Listings' read model (ADR 4). The order and the filters are Listings' query's (ADR 15),
 * and this adapter keeps them: it maps the filters across, maps each listing as it comes, and sorts nothing. Each point is the one
 * Listings answers anyone (ADR 115); this adapter moves nothing itself.
 */
export class ListingsTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async findPublished(
    place: SearchPlace,
    guests: number,
    filters: SearchFilters,
    acceptLanguage: string | null = null,
  ): Promise<ListingTerms[]> {
    const { region, ...rest } = place;
    const listings = await this.listings.findPublished(
      { ...rest, postalCodes: region ? { country: region.country, prefixes: region.prefixes } : null },
      guests,
      {
        currency: filters.currency,
        maxNightlyPrice: filters.maxPrice,
        amenities: filters.amenities,
        settings: filters.settings,
        petsAllowed: filters.pets,
        free: filters.free,
        venues: filters.venues,
        eventType: filters.eventType,
      },
      acceptLanguage,
    );
    return listings.map(toTerms);
  }

  /** Listings' host query answers the most recently created first; this adapter keeps the port's order, by id. */
  async findByHost(hostId: string): Promise<ListingTerms[]> {
    const listings = await this.listings.findByHost(hostId);
    return listings.map(toTerms).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async settingNames(): Promise<string[]> {
    return this.listings.settingNames();
  }

  async findById(listingId: string): Promise<ListingTerms | null> {
    const listing = await this.listings.findView(listingId);
    return listing ? toTerms(listing) : null;
  }

  /** Read as its host side reads it, the only read that carries the instructions; Booking decides who is given them. */
  async arrivalOf(listingId: string, checkIn: string, checkInFrom: string): Promise<ListingArrival | null> {
    const listing = await this.listings.findView(listingId, null, 'host');
    if (!listing) return null;
    const zone = listing.timeZone;
    return {
      timeZone: zone,
      dayStarts: instantIn(zone, checkIn, '00:00'),
      arrivesAt: instantIn(zone, checkIn, checkInFrom),
      instructionsFrom: instantIn(zone, dayBefore(checkIn), '00:00'),
      instructions: listing.arrivalInstructions,
      localTips: listing.localTips,
    };
  }

  async timeZoneOf(listingId: string): Promise<string | null> {
    const listing = await this.listings.findView(listingId, null, 'host');
    return listing ? listing.timeZone : null;
  }
}

function toTerms(listing: ListingView): ListingTerms {
  return {
    id: listing.id,
    hostId: listing.hostId,
    organisationId: listing.organisationId,
    title: listing.title,
    description: listing.description,
    language: listing.language,
    defaultLanguage: listing.defaultLanguage,
    city: listing.city,
    country: listing.country,
    capacity: listing.capacity,
    // A free listing asks no price: Booking reads its nights at 0 (the free-hosting storm).
    nightlyPrice: listing.nightlyPrice ?? 0,
    free: listing.free,
    freeMaxNights: listing.freeMaxNights,
    freeCardRequired: listing.freeCardRequired,
    venue: listing.eventVenue
      ? {
          attendees: listing.eventVenue.attendees,
          sleeps: listing.eventVenue.sleeps,
          eventTypes: [...listing.eventVenue.eventTypes],
          deposit: listing.eventVenue.deposit,
        }
      : null,
    cleaningFee: listing.cleaningFee,
    currency: listing.currency,
    cancellationPolicy: listing.cancellationPolicy,
    status: listing.status,
    minNights: listing.minNights,
    maxNights: listing.maxNights,
    touristTax: listing.touristTax,
    bookingMode: listing.bookingMode,
    houseRules: { ...listing.houseRules },
    settings: [...listing.settings],
    bookingWindow: {
      minNoticeDays: listing.bookingWindow.minNoticeDays,
      maxAdvanceDays: listing.bookingWindow.maxAdvanceDays,
    },
    arrivalDays: {
      checkInDays: [...listing.arrivalDays.checkInDays],
      checkOutDays: [...listing.arrivalDays.checkOutDays],
    },
    verified: listing.verified,
    verifiedAt: listing.verifiedAt,
    photos: listing.photos.map(({ id, url, type, size, addedAt }) => ({ id, url, type, size, addedAt })),
    location: listing.location
      ? {
          latitude: listing.location.latitude,
          longitude: listing.location.longitude,
          withinMetres: listing.location.withinMetres,
        }
      : null,
  };
}

/** The day before `day`, YYYY-MM-DD. */
function dayBefore(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
