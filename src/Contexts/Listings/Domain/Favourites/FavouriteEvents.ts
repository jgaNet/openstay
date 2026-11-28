import { DomainEvent } from '@Architecture/Domain';

/** A traveller saved a published listing to their favourites: the fact the Favourites aggregate records. */
export class ListingFavouritedEvent extends DomainEvent<{ travellerId: string; listingId: string }> {}

/** A traveller removed a listing from their favourites: the fact the Favourites aggregate records. */
export class ListingUnfavouritedEvent extends DomainEvent<{ travellerId: string; listingId: string }> {}
