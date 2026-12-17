import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { BookingSubject, INotificationSubjects } from '@Contexts/Notifications/Application/Ports/INotificationSubjects';
import { NotificationListing, NotificationPerson } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

/** The name the inbox shows of a person: the first name and the initial of the last, as a host reads a traveller's (ADR 145). */
function shortNameOf(firstName: string, lastName: string): string | null {
  const first = firstName.trim();
  if (!first) return null;
  const initial = [...lastName.trim()][0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

/**
 * Answers Notifications' INotificationSubjects (ADR 168) from Booking's read model (who stays, who hosts, which listing), Listings'
 * (its title in the notice's language, its cover) and Accounts' passports (the name). This is the only place Notifications reads them.
 */
export class NotificationSubjects implements INotificationSubjects {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly listings: IListingQueries,
    private readonly passports: IPassportQueries,
  ) {}

  async ofBooking(bookingId: string, readerId: string, language: string): Promise<BookingSubject | null> {
    const booking = await this.bookings.findView(bookingId);
    if (!booking) return null;
    const other =
      readerId === booking.hostId
        ? { id: booking.travellerId, role: 'traveller' as const }
        : readerId === booking.travellerId
          ? { id: booking.hostId, role: 'host' as const }
          : null;
    const [listing, person] = await Promise.all([
      this.ofListing(booking.listingId, language),
      other ? this.personOf(other.id, other.role) : Promise.resolve(null),
    ]);
    return { listing, person };
  }

  async ofListing(listingId: string, language: string): Promise<NotificationListing | null> {
    const listing = await this.listings.findView(listingId, language);
    if (!listing) return null;
    return { id: listing.id, title: listing.title, photo: listing.photos[0]?.url ?? null };
  }

  private async personOf(accountId: string, role: NotificationPerson['role']): Promise<NotificationPerson | null> {
    const passport = await this.passports.findByAccount(accountId);
    const name = passport ? shortNameOf(passport.firstName, passport.lastName) : null;
    return name ? { name, role } : null;
  }
}
