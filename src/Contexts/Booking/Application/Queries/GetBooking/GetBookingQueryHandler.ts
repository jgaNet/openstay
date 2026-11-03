import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import {
  BookingPayment,
  BookingPaymentStatus,
  PaymentRefundStatus,
} from '@Contexts/Booking/Application/ReadModel/BookingPayment';
import { BookingReadModel, bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';
import { contactShared, Refund } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * A booking for the traveller who made it and the host of its listing, and for nobody else: anyone else is told it is not
 * found (ADR 7). It shows as it is at this moment: a request whose time is up reads as expired (ADR 8). Once the booking was
 * confirmed, each party is given the other's email, read from Accounts when the booking is read; before that, none is (ADR 10).
 * A cancelled booking's refund is owed until OpenStay asks the provider, pending while the provider works on it, and refunded once it
 * says so: that is Payments' word, read with the payment (ADR 35).
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, string, IResult<BookingReadModel>> {
  constructor(
    bookings: IBookingQueries,
    private contacts: IContactDetails,
    private terms: IListingTerms,
    private collaborators: ICollaborators,
    private payments: IPaymentStatus,
  ) {
    super(bookings);
  }

  async execute(bookingId: string, context: ExecutionContext): Promise<IResult<BookingReadModel>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.queries.findById(bookingId);
    const listing = booking ? await this.terms.findListing(booking.listingId) : null;
    const permission = await permissionOver(listing, who, this.collaborators);
    if (!booking || (booking.travellerId !== who && booking.hostId !== who && permission === null)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    // The payment is Payments' word, and null for a request still waiting for its host (ADR 32). Its deadline is Booking's own,
    // given with it: the time a confirmed booking must be paid by, after which it lapses (ADR 34).
    const payment = await this.payments.statusOf(booking.id);
    const at = bookingShownAt(booking, new Date().toISOString());
    const shown: BookingReadModel = {
      ...at,
      ...(at.refund ? { refund: { amount: at.refund.amount, status: refundShown(payment) } } : {}),
      payment: payment ? paymentShown(payment, booking.paymentDueBy) : null,
    };
    if (!contactShared(shown.status)) return Result.ok(shown);

    const otherParty = who === booking.travellerId ? booking.hostId : booking.travellerId;
    const email = await this.contacts.emailOf(otherParty);
    return Result.ok(email === null ? shown : { ...shown, contact: { email } });
  }
}

/** The payment as the booking shows it: Payments' view without where its refund stands, which the booking's refund shows (ADR 35). */
function paymentShown(payment: BookingPaymentStatus, dueBy: string | undefined): BookingPayment {
  const shown: BookingPayment = {
    status: payment.status,
    verified: payment.verified,
    amount: payment.amount,
    fee: payment.fee,
    refunded: payment.refunded,
    disputed: payment.disputed,
    ...(payment.dispute === undefined ? {} : { dispute: payment.dispute }),
    ...(payment.actionUrl === undefined ? {} : { actionUrl: payment.actionUrl }),
  };
  return dueBy === undefined ? shown : { ...shown, dueBy };
}

/** A refund asked of the provider is pending; one it refunded is refunded; any other is owed, as it was before OpenStay asked (ADR 35). */
function refundShown(payment: BookingPaymentStatus | null): Refund['status'] {
  const status: PaymentRefundStatus | undefined = payment?.refundStatus;
  if (status === 'requested') return 'pending';
  if (status === 'refunded') return 'refunded';
  return 'owed';
}
