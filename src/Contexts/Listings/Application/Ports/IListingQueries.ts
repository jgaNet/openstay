import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingViews';

/** The listings as read models, for the screens. Never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, in whatever state it is, or null when there is none. */
  findView(id: string): Promise<ListingView | null>;
  /** The host's listings in every state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
}
