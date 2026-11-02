import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IPaymentQueries, RefundView } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/**
 * The refunds of a booking, oldest first, the cancellation's included. Its traveller reads them, and so does anyone who acts for
 * its listing: the host, a manager or a viewer of the organisation. Anyone else is told the booking does not exist.
 */
export class GetBookingRefundsQueryHandler extends QueryHandler<
  IPaymentQueries,
  { id: string },
  IResult<RefundView[]>
> {
  constructor(
    queries: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute({ id: bookingId }: { id: string }, context: ExecutionContext): Promise<IResult<RefundView[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    const accountId = caller.data.value;
    const booking = await this.queries.refundsOfBooking(bookingId);
    if (!booking) return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));

    if (booking.travellerId !== accountId) {
      const standing = await this.listingActors.standingOn(booking.listingId, accountId);
      if (standing === undefined)
        return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));
    }
    return Result.ok(booking.refunds);
  }
}
