import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripBookings } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { tripInvitationPage } from '@Contexts/Trips/Application/TripPages';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';

export type GetTripQuery = { id: string };

/**
 * A trip, as its members read it (ADR 179): its members by the names Accounts gives, its stages with their bookings as Booking and
 * Listings state them now, its visits by day and time. To anyone else it is refused NotATripMember.
 */
export class GetTripQueryHandler extends QueryHandler<ITripQueries, GetTripQuery, IResult<TripView>> {
  constructor(
    queries: ITripQueries,
    private readonly bookings: ITripBookings,
    private readonly members: ITripMembers,
    private readonly site: string,
  ) {
    super(queries);
  }

  async execute({ id }: GetTripQuery, context: ExecutionContext): Promise<IResult<TripView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);

    const trip = await this.queries.findRecord(id);
    if (!trip) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());

    const bookingIds = trip.stages.map(s => s.bookingId).filter((b): b is string => b !== null);
    const [bookings, names] = await Promise.all([
      bookingIds.length ? this.bookings.findBookings(bookingIds) : Promise.resolve(new Map()),
      this.members.namesOf(trip.members.map(m => m.accountId)),
    ]);

    return Result.ok({
      id: trip.id,
      name: trip.name,
      from: trip.from,
      to: trip.to,
      ownerId: trip.ownerId,
      invitation: trip.invitation,
      invitationUrl: tripInvitationPage(this.site, trip.invitation),
      createdAt: trip.createdAt,
      members: trip.members.map(m => ({
        accountId: m.accountId,
        name: names.get(m.accountId) ?? null,
        owner: m.accountId === trip.ownerId,
        joinedAt: m.joinedAt,
        startPlace: m.startPlace ?? null,
        startMode: m.startMode ?? null,
        startTime: m.startTime ?? null,
        endPlace: m.endPlace ?? null,
        endMode: m.endMode ?? null,
        endTime: m.endTime ?? null,
      })),
      stages: trip.stages.map(s => {
        const booking = s.bookingId ? bookings.get(s.bookingId) : undefined;
        return {
          id: s.id,
          place: s.place,
          checkIn: s.checkIn,
          checkOut: s.checkOut,
          nights: daysBetween(s.checkIn, s.checkOut),
          addedBy: s.addedBy,
          bookedElsewhere: s.bookedElsewhere,
          guide: s.guide ?? null,
          booking: s.bookingId
            ? {
                id: s.bookingId,
                status: booking?.status ?? null,
                cancelled: s.bookingCancelled,
                listingId: booking?.listingId ?? null,
                listingTitle: booking?.listingTitle ?? null,
              }
            : null,
        };
      }),
      visits: trip.visits,
      suggestions: trip.suggestions,
    });
  }
}
