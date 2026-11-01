import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { listingStandingOf } from '@Contexts/Booking/Application/Access/listingAccess';

/**
 * What the caller is to a booking: its host, a manager of the listing's organisation, its traveller, or a viewer of that
 * organisation. Undefined for anyone else, who does not see it. A manager is named before a traveller, so the one who
 * decides is never read as the one who only made the stay.
 */
export type BookingStanding = 'host' | 'manager' | 'traveller' | 'viewer';

/** The booking's parties, as a booking or a booking view names them. */
export interface BookingParties {
  listingId: string;
  hostId: string;
  travellerId: string;
}

/**
 * The caller's standing on a booking, read now: the host and the traveller are the booking's own facts; a manager or a
 * viewer is read from the listing's organisation, through the Collaborators port.
 */
export async function bookingStandingOf(
  listings: IListingTerms,
  collaborators: ICollaborators,
  booking: BookingParties,
  callerId: string,
): Promise<BookingStanding | undefined> {
  if (booking.hostId === callerId) return 'host';

  const listing = await listings.visibleTo(booking.listingId, callerId);
  const standing = listing ? await listingStandingOf(collaborators, listing, callerId) : undefined;
  if (standing === 'manager') return 'manager';
  if (booking.travellerId === callerId) return 'traveller';
  if (standing === 'viewer') return 'viewer';
  return undefined;
}
