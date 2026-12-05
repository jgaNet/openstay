import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { digestOfCancellation, refundableNow } from '@Contexts/Booking/Domain/Booking/CancellationDigest';

export type GetBookingQuery = { bookingId: string };

/**
 * A booking as the traveller who made it, the host of its listing, or a member of the listing's organisation reads it (ADR 27).
 * Any other caller, and an id that is not there, is the same refusal: the booking is not found. Once the booking is confirmed
 * (and still once it is cancelled, which only a confirmed booking can be), each party reads the other's email as `contact`;
 * before that, or when it was declined or expired, there is none. A member reads the traveller's. Every party reads the booking's
 * payment as `payment`: what it owes and whether it is due, under way or paid, or null when Payments owes nothing for it (ADR 32).
 * Every party reads what cancelling the booking now would refund, for themselves as the party cancelling, and the digest that binds
 * an approval of that cancellation (ADR 100): the traveller their share by the policy and the notice, the host the whole.
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  constructor(
    queries: IBookingQueries,
    private readonly contacts: IContactDetails,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly payments: IPaymentStatus,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const booking = await this.queries.findView(bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const listing = await this.listings.findById(booking.listingId);
    const member = await readsThroughOrganisation(listing?.organisationId ?? null, by.data.value, this.collaborators);
    if (booking.travellerId !== by.data.value && booking.hostId !== by.data.value && !member) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const paid = await this.payments.of(bookingId);
    // A cancelled booking's refund is the one Payments owes once it owes one: its amount, and where it is (ADR 35). Until then it
    // is what the cancellation said, owed.
    const owedBack = paid?.refund;
    const shown = owedBack && booking.cancellation ? { ...booking, refund: owedBack } : booking;
    const payment = paid === null ? null : { ...paid, refund: undefined };
    const cancellationNow = {
      by: booking.travellerId === by.data.value ? ('traveller' as const) : ('host' as const),
      refundable: 0,
    };
    cancellationNow.refundable = refundableNow({
      by: cancellationNow.by,
      cancellationPolicy: booking.cancellationPolicy,
      checkIn: booking.checkIn,
      lines: booking.lines,
      at: this.clock(),
    });
    const digest = digestOfCancellation({
      bookingId: booking.id,
      status: booking.status,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      lines: booking.lines,
      currency: booking.currency,
      cancellationPolicy: booking.cancellationPolicy,
      refundable: cancellationNow.refundable,
    });
    const read = { ...shown, payment, cancellationNow, digest };
    if (booking.status === 'confirmed' || booking.status === 'cancelled') {
      const other = booking.travellerId === by.data.value ? booking.hostId : booking.travellerId;
      const email = await this.contacts.emailOf(other);
      if (email !== null) return Result.ok({ ...read, contact: { email } });
    }
    return Result.ok(read);
  }
}
