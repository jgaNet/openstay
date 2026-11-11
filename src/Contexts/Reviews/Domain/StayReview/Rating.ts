import { isPublished } from '@Contexts/Reviews/Domain/StayReview/ReviewWindow';
import { StayReviewsReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

/**
 * A rating as a screen reads it: the average of each criterion over the published traveller's reviews, rounded half up to one
 * decimal, the overall (the average of those three rounded averages, rounded half up to one decimal), and how many reviews (ADR 61).
 */
export interface RatingView {
  cleanliness: number;
  accuracy: number;
  communication: number;
  overall: number;
  count: number;
}

/** The three ratings of one traveller's review, the only facts a rating averages. */
interface Ratings {
  cleanliness: number;
  accuracy: number;
  communication: number;
}

/**
 * The average of `total` over `count` reviews, rounded half up to one decimal, returned in tenths (4.25 is 43). Exact integer
 * arithmetic: the rounding is never left to a float that may land a hair below the half.
 */
function averageInTenths(total: number, count: number): number {
  return Math.floor((20 * total + count) / (2 * count));
}

/**
 * The overall of three averages given in tenths: their mean, rounded half up to one decimal, in tenths. The three are the rounded
 * averages, so the overall is an average of what the screen shows (ADR 61).
 */
function overallInTenths(cleanliness: number, accuracy: number, communication: number): number {
  return Math.floor((2 * (cleanliness + accuracy + communication) + 3) / 6);
}

/**
 * The rating of the reviews given, as they are published: a rating from the traveller's reviews of the stays whose two reviews
 * are published on `today` (ADR 60). `null` when none of them is published. The reviews are averaged as given, so a listing's
 * rating and a host's are the same rule over different reviews (ADR 61).
 */
export function ratingOf(reviews: Ratings[]): RatingView | null {
  if (reviews.length === 0) return null;
  const count = reviews.length;
  const sum = reviews.reduce(
    (total, each) => ({
      cleanliness: total.cleanliness + each.cleanliness,
      accuracy: total.accuracy + each.accuracy,
      communication: total.communication + each.communication,
    }),
    { cleanliness: 0, accuracy: 0, communication: 0 },
  );
  const cleanliness = averageInTenths(sum.cleanliness, count);
  const accuracy = averageInTenths(sum.accuracy, count);
  const communication = averageInTenths(sum.communication, count);
  return {
    cleanliness: cleanliness / 10,
    accuracy: accuracy / 10,
    communication: communication / 10,
    overall: overallInTenths(cleanliness, accuracy, communication) / 10,
    count,
  };
}

/** The traveller's reviews that are published on `today`, of the stays given: a stay's review counts once both are written or its window closed. */
export function publishedTravellerReviews(stays: StayReviewsReadModel[], today: string): Ratings[] {
  return stays.flatMap(stay =>
    stay.traveller && !stay.traveller.removed && isPublished(stay.checkOut, today, stay.guest !== null)
      ? [stay.traveller]
      : [],
  );
}

/**
 * The rating of each listing that has a published traveller's review, by listing id; a listing with none has no entry, and its
 * rating is `null` (ADR 61).
 */
export function ratingsOfListings(stays: StayReviewsReadModel[], today: string): Map<string, RatingView> {
  const byListing = new Map<string, StayReviewsReadModel[]>();
  for (const stay of stays) {
    const each = byListing.get(stay.listingId) ?? [];
    each.push(stay);
    byListing.set(stay.listingId, each);
  }
  const ratings = new Map<string, RatingView>();
  for (const [listingId, each] of byListing) {
    const rating = ratingOf(publishedTravellerReviews(each, today));
    if (rating) ratings.set(listingId, rating);
  }
  return ratings;
}
