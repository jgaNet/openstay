import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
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
    const member = await readsThroughOrganisation(listing?.organisationId ?? null, accountId, this.collaborators);
    const mayRead = booking.travellerId === accountId || booking.hostId === accountId || member;

    const payment = await this.payments.of(bookingId);
    const paid = payment?.status === 'paid' || payment?.status === 'declared';
    const unpaidPastDeadline = payment !== null && !paid && payment.dueBy !== undefined && new Date(payment.dueBy) < at;
    const tookPlace = booking.status === 'confirmed' && !unpaidPastDeadline && booking.checkOut < today;

    return {
      bookingId,
      listingId: booking.listingId,
      travellerId: booking.travellerId,
      checkOut: booking.checkOut,
      tookPlace,
      mayRead,
    };
  }
}
