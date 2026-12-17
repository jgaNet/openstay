import { StayReviews } from './StayReviews';
import { ReviewRemovedEvent } from './StayReviewEvents';

const COMMENT = 'The flat was clean and the host answered at once.';
const REASON = 'Says something that is not about the stay.';

function opened(): StayReviews {
  return StayReviews.open({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    checkOut: '2026-11-10',
  });
}

function bothWritten() {
  const reviews = opened();
  const travellerReviewId = reviews.reviewByTraveller({
    authorId: 'traveller-1',
    tookPlace: true,
    today: '2026-11-11',
    at: new Date('2026-11-11T09:00:00Z'),
    cleanliness: 5,
    accuracy: 4,
    communication: 5,
    comment: COMMENT,
  }).data!;
  const guestReviewId = reviews.reviewByGuest({
    authorId: 'host-1',
    tookPlace: true,
    today: '2026-11-12',
    at: new Date('2026-11-12T09:00:00Z'),
    rating: 4,
    comment: COMMENT,
  }).data!;
  reviews.pullDomainEvents();
  return { reviews, travellerReviewId, guestReviewId };
}

describe('StayReviews: an upheld report removes the review', () => {
  it('removes the traveller review once, records ReviewRemoved, and keeps the slot taken', () => {
    const { reviews, travellerReviewId, guestReviewId } = bothWritten();

    const removed = reviews.removeUpheld(travellerReviewId);
    expect(removed.isSuccess()).toBe(true);
    expect(removed.data).toBe(true);

    const [event] = reviews.pullDomainEvents() as ReviewRemovedEvent[];
    expect(event).toBeInstanceOf(ReviewRemovedEvent);
    expect(event.payload).toEqual({ reviewId: travellerReviewId, bookingId: 'booking-1', authorId: 'traveller-1' });

    const snapshot = reviews.toSnapshot();
    expect(snapshot.traveller?.removed).toBe(true);
    expect(snapshot.guest?.id).toBe(guestReviewId);
    expect(snapshot.guest?.removed).toBe(false);

    // The author cannot write their one review again.
    const again = reviews.reviewByTraveller({
      authorId: 'traveller-1',
      tookPlace: true,
      today: '2026-11-11',
      at: new Date('2026-11-11T10:00:00Z'),
      cleanliness: 5,
      accuracy: 5,
      communication: 5,
      comment: COMMENT,
    });
    expect(again.isFailure()).toBe(true);
  });

  it('refuses a report of a removed review, for everyone, and a reply to it', () => {
    const { reviews, travellerReviewId } = bothWritten();
    reviews.removeUpheld(travellerReviewId);
    reviews.pullDomainEvents();

    const reported = reviews.reportReview({
      reviewId: travellerReviewId,
      reporterId: 'host-2',
      today: '2026-11-12',
      at: new Date('2026-11-12T10:00:00Z'),
      reason: REASON,
    });
    expect(reported.isFailure()).toBe(true);

    const replied = reviews.replyToTravellerReview({
      reviewId: travellerReviewId,
      authorId: 'host-1',
      today: '2026-11-12',
      at: new Date('2026-11-12T10:00:00Z'),
      text: 'A reply that the removed review no longer carries.',
    });
    expect(replied.isFailure()).toBe(true);
  });

  it('removes the guest review and leaves the traveller review as it was', () => {
    const { reviews, travellerReviewId, guestReviewId } = bothWritten();

    expect(reviews.removeUpheld(guestReviewId).data).toBe(true);
    const snapshot = reviews.toSnapshot();
    expect(snapshot.guest?.removed).toBe(true);
    expect(snapshot.traveller?.id).toBe(travellerReviewId);
    expect(snapshot.traveller?.removed).toBe(false);
  });

  it('records nothing when the review is already removed', () => {
    const { reviews, travellerReviewId } = bothWritten();
    reviews.removeUpheld(travellerReviewId);
    reviews.pullDomainEvents();

    const again = reviews.removeUpheld(travellerReviewId);
    expect(again.isSuccess()).toBe(true);
    expect(again.data).toBe(false);
    expect(reviews.pullDomainEvents()).toEqual([]);
  });

  it('is a not-found for a review the stay does not have', () => {
    const { reviews } = bothWritten();
    expect(reviews.removeUpheld('no-such-review').isFailure()).toBe(true);
  });
});

describe('StayReviews: a decision reversed on appeal shows the review again (ADR 154)', () => {
  it('restores a removed review once, records ReviewRestored, and leaves a review shown as it is', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(reviews.restoreUpheld(travellerReviewId).data).toBe(false);

    reviews.removeUpheld(travellerReviewId);
    reviews.pullDomainEvents();
    expect(reviews.restoreUpheld(travellerReviewId).data).toBe(true);
    const events = reviews.pullDomainEvents();
    expect(events.map(each => each.constructor.name)).toEqual(['ReviewRestoredEvent']);
    expect(events[0].payload).toEqual({ reviewId: travellerReviewId, bookingId: 'booking-1', authorId: 'traveller-1' });
    expect(reviews.toSnapshot().traveller?.removed).toBe(false);

    expect(reviews.restoreUpheld(travellerReviewId).data).toBe(false);
    expect(reviews.restoreUpheld('nope').isFailure()).toBe(true);
  });
});
