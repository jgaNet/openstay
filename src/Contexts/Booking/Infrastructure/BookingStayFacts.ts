import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IStayFacts, StayFacts } from '@Contexts/Booking/Domain/Booking/Ports/IStayFacts';

/**
 * Answers `IStayFacts` from Booking's own read models: the booking, its listing's organisation, and its payment. A booking still
 * unpaid past its payment's deadline is lapsed for this answer, even before the sweep says so (ADR 34, ADR 59).
 */
export class BookingStayFacts implements IStayFacts {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly payments: IPaymentStatus,
  ) {}

  async findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayFacts | null> {
    const booking = await this.bookings.findView(bookingId);
    if (!booking) return null;

    const listing = await this.listings.findById(booking.listingId);
    const organisationId = listing?.organisationId ?? null;
    // What the account may do in the listing's organisation, read once: a viewer reads the booking, a manager or owner is on the host side.
    const permission =
      organisationId === null ? null : await this.collaborators.permissionIn(accountId, organisationId);
    const mayRead = booking.travellerId === accountId || booking.hostId === accountId || permission !== null;
    const hostSide = booking.hostId === accountId || permission === 'owner' || permission === 'manager';

    const payment = await this.payments.of(bookingId);
    const paid = payment?.status === 'paid' || payment?.status === 'declared';
    const unpaidPastDeadline = payment !== null && !paid && payment.dueBy !== undefined && new Date(payment.dueBy) < at;
    const tookPlace = booking.status === 'confirmed' && !unpaidPastDeadline && booking.checkOut <= today;
    const begun = booking.status === 'confirmed' && !unpaidPastDeadline && booking.checkIn <= today;

    return {
      bookingId,
      listingId: booking.listingId,
      travellerId: booking.travellerId,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      begun,
      tookPlace,
      mayRead,
      hostSide,
      currency: booking.currency,
    };
  }
}
