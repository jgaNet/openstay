import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripBookings } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { tripInvitationPage } from '@Contexts/Trips/Application/TripPages';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { GuideProgressSnapshot } from '@Contexts/Trips/Domain/GuideProgress/DTOs';
import { progressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';
import { TripSnapshot, TripVisit } from '@Contexts/Trips/Domain/Trip/DTOs';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripReviewView, TripView, TripVisitView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';

/** Visits as their trip is read, each with what its guide is, or null (ADR 238). */
export function withGuides(
  visits: TripVisit[],
  guides: Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>,
  progress: Map<string, GuideProgressSnapshot>,
): TripVisitView[] {
  return visits.map(v => {
    const guide = guides.get(v.id);
    if (!guide) return { ...v, guide: null };
    const { stepIds, ...summary } = guide;
    return {
      ...v,
      guide: { ...summary, completedSteps: progressView(progress.get(v.id) ?? null, stepIds).completedSteps },
    };
  });
}

/** Each member's review of a trip (the storm trip-review), the earliest first. */
export function reviewsOf(trip: TripSnapshot): TripReviewView[] {
  return trip.members
    .flatMap(m => (m.review ? [{ accountId: m.accountId, ...m.review }] : []))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

export type GetTripQuery = { id: string };

/**
 * A trip, as its members read it (ADR 179): its members by the names Accounts gives, its stages with their bookings as Booking and
 * Listings state them now, its visits by day and time. To anyone else it is refused NotATripMember.
 */
export class GetTripQueryHandler extends QueryHandler<ITripQueries, GetTripQuery, IResult<TripView>> {
  constructor(
    queries: ITripQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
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
    const [bookings, names, guides, progress] = await Promise.all([
      bookingIds.length ? this.bookings.findBookings(bookingIds) : Promise.resolve(new Map()),
      this.members.namesOf(trip.members.map(m => m.accountId)),
      this.guides.summariesOfTrip(trip.id),
      this.progress.ofTrip(trip.id, caller.data.value),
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
      // Each visit with the caller's own reminder of it (the storm visit-reminders).
      visits: withGuides(trip.visits, guides, progress).map(v => ({
        ...v,
        reminder: trip.members.find(m => m.accountId === caller.data.value)?.reminders?.[v.id] ?? null,
      })),
      suggestions: trip.suggestions,
      reviews: reviewsOf(trip),
      share: trip.shareKey ? { key: trip.shareKey } : null,
    });
  }
}
