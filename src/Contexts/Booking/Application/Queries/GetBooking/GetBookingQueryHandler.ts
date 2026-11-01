import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';

/** The booking asked for, by its id. */
export interface GetBookingQuery {
  id: string;
}

/**
 * The traveller who made a booking and the host of its listing read it. For anyone else it does not exist. Once the booking
 * is confirmed, each party reads the other's email; a cancelled booking was confirmed, so it still shows them. A request
 * that waits, is declined or expires shows nothing (docs/adr/0009-the-booking-history-and-contact-details.md).
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  constructor(
    queries: IBookingQueries,
    private readonly contacts: IContactDetails,
  ) {
    super(queries);
  }

  async execute({ id }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const view = await this.queries.findView(id);
    const who = caller.data.value;
    if (!view || (view.travellerId !== who && view.hostId !== who)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }

    const confirmed = view.status === BookingStatus.CONFIRMED || view.status === BookingStatus.CANCELLED;
    if (!confirmed) return Result.ok(view);

    const otherParty = who === view.travellerId ? view.hostId : view.travellerId;
    const email = await this.contacts.emailOf(otherParty);
    return Result.ok(email === undefined ? view : { ...view, contact: { email } });
  }
}
