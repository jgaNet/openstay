import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { bookingStandingOf } from '@Contexts/Booking/Application/Access/bookingAccess';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';

/** The booking asked for, by its id. */
export interface GetBookingQuery {
  id: string;
}

/**
 * The traveller who made a booking reads it, and so do its host, a manager of its listing's organisation and a viewer of
 * it. For anyone else it does not exist. Once the booking is confirmed, each party reads the other's email, and the host's
 * side reads the traveller's; a cancelled booking was confirmed, so it still shows them. A request that waits, is declined
 * or expires shows nothing (docs/adr/0009-the-booking-history-and-contact-details.md). Its payment is shown to the same
 * readers with the moment it is due by, and is null for a request still waiting (docs/adr/0029-paying-a-booking.md).
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  constructor(
    queries: IBookingQueries,
    private readonly contacts: IContactDetails,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly payments: IPaymentStatus,
  ) {
    super(queries);
  }

  async execute({ id }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const view = await this.queries.findView(id);
    const who = caller.data.value;
    const standing = view && (await bookingStandingOf(this.listings, this.collaborators, view, who));
    if (!view || !standing) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }

    const { paymentDueBy, ...shown } = view;
    const paid = await this.payments.paymentOf(id);
    const { refund: refundState, ...shownPayment } = paid ?? {};
    const payment = paid
      ? ({ ...shownPayment, ...(paymentDueBy ? { dueBy: paymentDueBy } : {}) } as NonNullable<BookingView['payment']>)
      : null;
    // A cancelled booking's refund says where the money is, as Payments knows it; a booking never paid keeps it owed.
    const refund = shown.refund && refundState ? { ...shown.refund, status: refundState } : shown.refund;
    const withPayment: BookingView = { ...shown, ...(refund ? { refund } : {}), payment };

    const confirmed = view.status === BookingStatus.CONFIRMED || view.status === BookingStatus.CANCELLED;
    if (!confirmed) return Result.ok(withPayment);

    const otherParty = standing === 'traveller' ? view.hostId : view.travellerId;
    const email = await this.contacts.emailOf(otherParty);
    return Result.ok(email === undefined ? withPayment : { ...withPayment, contact: { email } });
  }
}
