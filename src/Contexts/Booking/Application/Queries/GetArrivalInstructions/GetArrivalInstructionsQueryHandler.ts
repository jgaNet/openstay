import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { ArrivalInstructionsView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { ArrivalInstructionsNotYet } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { digestOfArrival } from '@Contexts/Booking/Domain/Booking/ArrivalDigest';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetArrivalInstructionsQuery = { bookingId: string };

/**
 * The arrival of a stay with its instructions and the host's local tips: for the host of its listing and the members of the listing's organisation at any
 * time; for the traveller who made it once the booking is confirmed and paid, from the day before the arrival in the listing's time
 * zone on (ArrivalInstructionsNotYet before). Any other caller, and an id that is not there, is the same refusal: not found.
 */
export class GetArrivalInstructionsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetArrivalInstructionsQuery,
  IResult<ArrivalInstructionsView>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetArrivalInstructionsQuery,
    context: ExecutionContext,
  ): Promise<IResult<ArrivalInstructionsView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const notFound = Result.fail(new NotFoundException('Booking', 'Booking not found'));
    const booking = await this.queries.findArrival(bookingId);
    if (!booking) return notFound;
    const listing = await this.listings.findById(booking.listingId);
    const traveller = booking.travellerId === by.data.value;
    const host =
      booking.hostId === by.data.value ||
      (await readsThroughOrganisation(listing?.organisationId ?? null, by.data.value, this.collaborators));
    if (!traveller && !host) return notFound;

    const arrival = await this.listings.arrivalOf(booking.listingId, booking.checkIn, booking.checkInFrom);
    if (!arrival) return notFound;

    const at = this.clock();
    const stay = booking.status === 'confirmed' && booking.paid;
    if (!host && (!stay || at.getTime() < arrival.instructionsFrom.getTime())) {
      return Result.fail(new ArrivalInstructionsNotYet(arrival.instructionsFrom.toISOString()));
    }

    return Result.ok({
      bookingId: booking.bookingId,
      checkIn: booking.checkIn,
      arrivesAt: arrival.arrivesAt.toISOString(),
      timeZone: arrival.timeZone,
      instructions: arrival.instructions,
      localTips: arrival.localTips,
      arrival: booking.arrival,
      confirmable: traveller && stay && booking.arrival === null && at.getTime() >= arrival.dayStarts.getTime(),
      digest: digestOfArrival({
        bookingId: booking.bookingId,
        status: booking.status,
        paid: booking.paid,
        arrival: booking.arrival?.how ?? null,
      }),
    });
  }
}
