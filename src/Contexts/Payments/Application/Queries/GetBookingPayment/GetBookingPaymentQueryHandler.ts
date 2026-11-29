import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { digestOfPayment } from '@Contexts/Payments/Domain/Payment/PaymentDigest';
import { PaymentView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

export type GetBookingPaymentQuery = { bookingId: string };

/** A booking's payment as its parties read it, with the digest that binds an approval of a decision on it (ADR 100). */
export type BookingPaymentView = PaymentView & { digest: string };

/**
 * The payment of a booking, for the traveller, the host of its listing and the members of the listing's organisation, as they read
 * the booking (ADR 32): what it owes, where it stands, its refunds and its proof of transfer; and the digest that binds an approval
 * of declaring it paid or confirming its transfer to the payment as it stands now (ADR 100). A booking that owes no payment yet is
 * refused by name; any other caller is refused as the booking is not found.
 */
export class GetBookingPaymentQueryHandler extends QueryHandler<
  IPaymentQueries,
  GetBookingPaymentQuery,
  IResult<BookingPaymentView>
> {
  constructor(
    queries: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetBookingPaymentQuery,
    context: ExecutionContext,
  ): Promise<IResult<BookingPaymentView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const parties = await this.queries.findRefundsByBooking(bookingId);
    if (!parties) return Result.fail(new PaymentNotDue());
    const reads =
      parties.travellerId === by.data.value ||
      (parties.listingId !== null && (await this.listingActors.seesListing(parties.listingId, by.data.value)));
    if (!reads) return Result.fail(new NotFoundException('Payments', 'Booking not found'));

    const payment = await this.queries.findByBooking(bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());
    return Result.ok({
      ...payment,
      digest: digestOfPayment({
        bookingId,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        refunded: payment.refunded,
        transferStatus: payment.transfer?.status ?? null,
      }),
    });
  }
}
