import {
  StayReviewsReadModel,
  TravellerReviewReadModel,
} from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';
import { publishedTravellerReviews, ratingOf, ratingsOfListings } from '@Contexts/Reviews/Domain/StayReview/Rating';

function review(cleanliness: number, accuracy: number, communication: number): TravellerReviewReadModel {
  return {
    id: 'review',
    bookingId: 'booking',
    authorId: 'traveller',
    cleanliness,
    accuracy,
    communication,
    comment: 'A comment of twenty characters or more.',
    createdAt: '2026-05-02T10:00:00.000Z',
    reply: null,
    removed: false,
  };
}

/** A stay checked out on 2026-05-01: its window closes at the end of 2026-05-15. */
function stay(
  listingId: string,
  traveller: TravellerReviewReadModel | null,
  guestWritten = false,
  checkOut = '2026-05-01',
): StayReviewsReadModel {
  return {
    bookingId: `booking-${listingId}-${checkOut}`,
    listingId,
    travellerId: 'traveller',
    checkOut,
    traveller,
    guest: guestWritten
      ? {
          id: 'guest-review',
          bookingId: 'booking',
          authorId: 'host',
          rating: 5,
          appreciation: null,
          comment: 'A comment of twenty characters or more.',
          createdAt: '2026-05-03T10:00:00.000Z',
          removed: false,
        }
      : null,
  };
}

const INSIDE_WINDOW = '2026-05-10';
const AFTER_WINDOW = '2026-05-16';

describe('ratingOf', () => {
  it('rounds each criterion’s average half up to one decimal, so 4.25 is 4.3', () => {
    const rating = ratingOf([review(4, 5, 3), review(4, 5, 3), review(4, 5, 4), review(5, 4, 4)]);

    expect(rating).toEqual({ cleanliness: 4.3, accuracy: 4.8, communication: 3.5, overall: 4.2, count: 4 });
  });

  it('takes the overall as the average of the three rounded averages, rounded half up', () => {
    // The averages are 4.25, 4.25 and 4.5. Rounded first they are 4.3, 4.3 and 4.5, which average to 4.37, so the overall is 4.4.
    // Averaged unrounded they would be 4.33, so the overall would be 4.3: the overall is of what the screen shows.
    const rating = ratingOf([review(4, 4, 5), review(4, 4, 4), review(4, 4, 5), review(5, 5, 4)]);

    expect(rating).toEqual({ cleanliness: 4.3, accuracy: 4.3, communication: 4.5, overall: 4.4, count: 4 });
  });

  it('is null with no review, and counts the reviews it averages', () => {
    expect(ratingOf([])).toBeNull();
    expect(ratingOf([review(5, 5, 5)])).toEqual({
      cleanliness: 5,
      accuracy: 5,
      communication: 5,
      overall: 5,
      count: 1,
    });
  });
});

describe('publication', () => {
  it('counts a traveller’s review once both reviews of the stay are written', () => {
    const stays = [stay('listing', review(5, 5, 5), true)];

    expect(publishedTravellerReviews(stays, INSIDE_WINDOW)).toHaveLength(1);
  });

  it('counts a lone traveller’s review only once its window has closed', () => {
    const stays = [stay('listing', review(5, 5, 5))];

    expect(publishedTravellerReviews(stays, INSIDE_WINDOW)).toHaveLength(0);
    expect(publishedTravellerReviews(stays, AFTER_WINDOW)).toHaveLength(1);
  });

  it('gives a listing no rating while its only review is unpublished', () => {
    const ratings = ratingsOfListings([stay('listing', review(1, 1, 1))], INSIDE_WINDOW);

    expect(ratings.has('listing')).toBe(false);
  });
});

describe('ratingsOfListings', () => {
  it('averages each listing’s published reviews alone', () => {
    const ratings = ratingsOfListings(
      [
        stay('a', review(5, 5, 5), true),
        stay('a', review(3, 3, 3), true, '2026-05-02'),
        stay('b', review(1, 1, 1), true),
      ],
      INSIDE_WINDOW,
    );

    expect(ratings.get('a')).toEqual({ cleanliness: 4, accuracy: 4, communication: 4, overall: 4, count: 2 });
    expect(ratings.get('b')).toEqual({ cleanliness: 1, accuracy: 1, communication: 1, overall: 1, count: 1 });
  });

  it('pools all the reviews for a host, not an average of the listings’ ratings', () => {
    const stays = [
      stay('a', review(5, 5, 5), true),
      stay('b', review(3, 3, 3), true),
      stay('b', review(3, 3, 3), true, '2026-05-02'),
      stay('b', review(3, 3, 3), true, '2026-05-03'),
    ];

    const host = ratingOf(publishedTravellerReviews(stays, INSIDE_WINDOW));

    // (5 + 3 + 3 + 3) / 4 = 3.5, where the average of the listings' ratings would be (5 + 3) / 2 = 4
    expect(host).toEqual({ cleanliness: 3.5, accuracy: 3.5, communication: 3.5, overall: 3.5, count: 4 });
  });
});
