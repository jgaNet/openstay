import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { RefundView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

export type GetBookingRefundsQuery = { bookingId: string };

/**
 * The refunds of a booking, oldest first, the cancellation's included (ADR 36). The traveller, the host of its listing and a member
 * of the listing's organisation read them, as they read the booking; any other caller is refused as the booking is not found. A
 * booking that owes no payment has none.
 */
export class GetBookingRefundsQueryHandler extends QueryHandler<
  IPaymentQueries,
  GetBookingRefundsQuery,
  IResult<RefundView[]>
> {
  constructor(
    queries: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetBookingRefundsQuery, context: ExecutionContext): Promise<IResult<RefundView[]>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const booking = await this.queries.findRefundsByBooking(bookingId);
    if (!booking) return Result.ok([]);

    const reads =
      booking.travellerId === by.data.value ||
      (booking.listingId !== null && (await this.listingActors.seesListing(booking.listingId, by.data.value)));
    if (!reads) return Result.fail(new NotFoundException('Payments', 'Booking not found'));

    return Result.ok(booking.refunds);
  }
}
