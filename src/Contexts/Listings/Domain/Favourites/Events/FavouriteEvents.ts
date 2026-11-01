import { DomainEvent } from '@Architecture/Domain';

/** A traveller saved a published listing to their favourites, at the moment given. */
export interface ListingFavouritedPayload {
  travellerId: string;
  listingId: string;
  savedAt: string;
}

export class ListingFavouritedEvent extends DomainEvent<ListingFavouritedPayload> {}

/** A traveller removed a listing from their favourites. */
export interface ListingUnfavouritedPayload {
  travellerId: string;
  listingId: string;
}

export class ListingUnfavouritedEvent extends DomainEvent<ListingUnfavouritedPayload> {}
