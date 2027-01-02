import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { reviewsOf } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { SharedTripView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';

export type GetSharedTripQuery = { key: string };

/**
 * A trip as its public page shows it (the storm trip-review), from its snapshot and its reviewers' names: only what may be shown to
 * anyone — never an account, a booking, an address, a reference, a calendar or an invitation.
 */
export function sharedTripView(trip: TripSnapshot, names: Map<string, string>): SharedTripView {
  const reviews = reviewsOf(trip);
  const total = reviews.reduce((sum, r) => sum + r.rating, 0);
  return {
    name: trip.name,
    from: trip.from,
    to: trip.to,
    stages: trip.stages.map(s => ({
      place: s.place.name,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      nights: daysBetween(s.checkIn, s.checkOut),
    })),
    visits: trip.visits.map(v => ({
      day: v.day,
      time: v.time,
      title: v.title,
      kind: v.kind,
      place: v.place?.name ?? null,
      done: v.done ?? false,
    })),
    members: trip.members.length,
    reviews: reviews.map(r => ({
      rating: r.rating,
      comment: r.comment,
      at: r.at,
      author: names.get(r.accountId) ?? null,
    })),
    rating: {
      average: reviews.length ? Math.round((total / reviews.length) * 10) / 10 : null,
      count: reviews.length,
    },
  };
}

/**
 * A trip shared by its public link (the storm trip-review): anyone with the key reads it, signed in or not, as `sharedTripView` shows
 * it. A key no trip is shared by — never drawn, dropped when its members stopped sharing, or of a deleted trip — is not found.
 */
export class GetSharedTripQueryHandler extends QueryHandler<ITripQueries, GetSharedTripQuery, IResult<SharedTripView>> {
  constructor(
    queries: ITripQueries,
    private readonly members: ITripMembers,
  ) {
    super(queries);
  }

  async execute({ key }: GetSharedTripQuery, _context: ExecutionContext): Promise<IResult<SharedTripView>> {
    const trip = await this.queries.findByShareKey(key);
    if (!trip) return Result.fail(new NotFoundException('Trips', 'No trip is shared by this link'));
    const reviewers = trip.members.filter(m => m.review).map(m => m.accountId);
    const names = reviewers.length ? await this.members.namesOf(reviewers) : new Map<string, string>();
    return Result.ok(sharedTripView(trip, names));
  }
}
