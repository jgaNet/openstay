import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';
import {
  BookingSubject,
  ConversationSubject,
  INotificationSubjects,
} from '@Contexts/Notifications/Application/Ports/INotificationSubjects';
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
 * (its title in the notice's language, its cover) and Accounts' passports (the name), and a conversation's from Messaging's read models
 * (ADR 169). This is the only place Notifications reads them.
 */
export class NotificationSubjects implements INotificationSubjects {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly listings: IListingQueries,
    private readonly passports: IPassportQueries,
    private readonly conversations?: IConversationQueries,
    private readonly teams?: ITeamConversationQueries,
  ) {}

  async ofConversation(
    conversationId: string,
    readerId: string,
    language: string,
  ): Promise<ConversationSubject | null> {
    const conversation = this.conversations ? await this.conversations.findRecord(conversationId) : null;
    if (conversation) {
      const view = await this.listings.findView(conversation.listingId, language);
      const listing = view ? { id: view.id, title: view.title, photo: view.photos[0]?.url ?? null } : null;
      // The traveller reads the host; the host, or a manager of the listing, reads the traveller.
      const other =
        readerId === conversation.travellerId
          ? view
            ? await this.personOf(view.hostId, 'host')
            : null
          : await this.personOf(conversation.travellerId, 'traveller');
      return { listing, name: other?.name ?? null, team: false };
    }
    const team = this.teams ? await this.teams.findForTeam(conversationId) : null;
    if (!team) return null;
    const account = readerId === team.accountId ? null : await this.personOf(team.accountId, 'traveller');
    return { listing: null, name: account?.name ?? null, team: true };
  }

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
    return { listing, person, stay: { checkIn: booking.checkIn, checkOut: booking.checkOut } };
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
