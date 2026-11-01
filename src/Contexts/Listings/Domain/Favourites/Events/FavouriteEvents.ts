import { DomainEvent } from '@Architecture/Domain';

/** A traveller saved a published listing to its favourites: the fact, with whom it concerns. */
export class ListingFavouritedEvent extends DomainEvent<{ travellerId: string; listingId: string }> {}
/** A traveller removed a listing from its favourites. */
export class ListingUnfavouritedEvent extends DomainEvent<{ travellerId: string; listingId: string }> {}
