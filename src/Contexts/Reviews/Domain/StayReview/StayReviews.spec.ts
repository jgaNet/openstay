import { StayReviews } from './StayReviews';
import { addDays, isInReviewWindow, isPublished } from './ReviewWindow';
import { GuestReviewedEvent, StayReviewedEvent } from './StayReviewEvents';

const COMMENT = 'The flat was clean and the host answered at once.';

function opened(): StayReviews {
  return StayReviews.open({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    checkOut: '2026-11-10',
  });
}

function travellerReview(overrides: Record<string, unknown> = {}) {
  return {
    authorId: 'traveller-1',
    tookPlace: true,
    today: '2026-11-11',
    at: new Date('2026-11-11T09:00:00Z'),
    cleanliness: 5,
    accuracy: 4,
    communication: 5,
    comment: COMMENT,
    ...overrides,
  };
}

function guestReview(overrides: Record<string, unknown> = {}) {
  return {
    authorId: 'host-1',
    tookPlace: true,
    today: '2026-11-12',
    at: new Date('2026-11-12T09:00:00Z'),
    rating: 4,
    comment: COMMENT,
    ...overrides,
  };
}

describe('StayReviews: the traveller reviews the stay', () => {
  it('is written by the traveller of a stay that took place, in the window after its check-out', () => {
    const reviews = opened();
    const written = reviews.reviewByTraveller(travellerReview());
    expect(written.isFailure()).toBe(false);
    expect(reviews.toSnapshot()).toMatchObject({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      travellerId: 'traveller-1',
      checkOut: '2026-11-10',
      guest: null,
      traveller: {
        id: written.data,
        authorId: 'traveller-1',
        cleanliness: 5,
        accuracy: 4,
        communication: 5,
        comment: COMMENT,
        createdAt: '2026-11-11T09:00:00.000Z',
      },
      version: 0,
    });
  });

  it('records the StayReviewed fact with the review it was made as', () => {
    const reviews = opened();
    reviews.reviewByTraveller(travellerReview());
    const events = reviews.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(StayReviewedEvent);
  });

  it('is refused for a stay that did not take place', () => {
    expect(opened().reviewByTraveller(travellerReview({ tookPlace: false })).error!.type).toBe('StayDidNotTakePlace');
  });

  it('is refused the day of the check-out, and once the 14 days after it are over', () => {
    expect(opened().reviewByTraveller(travellerReview({ today: '2026-11-10' })).error!.type).toBe(
      'OutsideReviewWindow',
    );
    expect(
      opened()
        .reviewByTraveller(travellerReview({ today: '2026-11-24' }))
        .isFailure(),
    ).toBe(false);
    expect(opened().reviewByTraveller(travellerReview({ today: '2026-11-25' })).error!.type).toBe(
      'OutsideReviewWindow',
    );
  });

  it('is refused for a rating that is not a whole number from 1 to 5, and for a comment out of 20 to 2,000 characters', () => {
    expect(opened().reviewByTraveller(travellerReview({ cleanliness: 0 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByTraveller(travellerReview({ accuracy: 6 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByTraveller(travellerReview({ communication: 3.5 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByTraveller(travellerReview({ comment: 'Too short.' })).error!.type).toBe('InvalidComment');
    expect(opened().reviewByTraveller(travellerReview({ comment: 'x'.repeat(2001) })).error!.type).toBe(
      'InvalidComment',
    );
    expect(
      opened()
        .reviewByTraveller(travellerReview({ comment: 'x'.repeat(20) }))
        .isFailure(),
    ).toBe(false);
    expect(
      opened()
        .reviewByTraveller(travellerReview({ comment: 'x'.repeat(2000) }))
        .isFailure(),
    ).toBe(false);
  });

  it('is written once: a second traveller review of the stay is refused, and nothing changes', () => {
    const reviews = opened();
    reviews.reviewByTraveller(travellerReview());
    const before = reviews.toSnapshot();
    expect(reviews.reviewByTraveller(travellerReview({ comment: 'x'.repeat(30) })).error!.type).toBe(
      'StayAlreadyReviewed',
    );
    expect(reviews.toSnapshot()).toEqual(before);
  });
});

describe('StayReviews: the host reviews the guest', () => {
  it('is written after the traveller reviewed, in the same window, and records the GuestReviewed fact', () => {
    const reviews = opened();
    reviews.reviewByTraveller(travellerReview());
    reviews.pullDomainEvents();
    const written = reviews.reviewByGuest(guestReview());
    expect(written.isFailure()).toBe(false);
    expect(reviews.toSnapshot().guest).toMatchObject({
      id: written.data,
      authorId: 'host-1',
      rating: 4,
      comment: COMMENT,
      createdAt: '2026-11-12T09:00:00.000Z',
    });
    const events = reviews.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(GuestReviewedEvent);
  });

  it('is written without the traveller having reviewed, and is written once', () => {
    const reviews = opened();
    expect(reviews.reviewByGuest(guestReview()).isFailure()).toBe(false);
    expect(reviews.reviewByGuest(guestReview({ rating: 1 })).error!.type).toBe('GuestAlreadyReviewed');
  });

  it('is refused for a stay that did not take place, outside the window, and for a rating or comment out of range', () => {
    expect(opened().reviewByGuest(guestReview({ tookPlace: false })).error!.type).toBe('StayDidNotTakePlace');
    expect(opened().reviewByGuest(guestReview({ today: '2026-11-10' })).error!.type).toBe('OutsideReviewWindow');
    expect(opened().reviewByGuest(guestReview({ today: '2026-11-25' })).error!.type).toBe('OutsideReviewWindow');
    expect(opened().reviewByGuest(guestReview({ rating: 0 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByGuest(guestReview({ rating: 5.5 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByGuest(guestReview({ comment: 'Short.' })).error!.type).toBe('InvalidComment');
  });
});

describe('StayReviews: rebuilt from storage', () => {
  it('is rebuilt without a new fact, and corrupted storage is a programming error', () => {
    const reviews = opened();
    reviews.reviewByTraveller(travellerReview());
    reviews.reviewByGuest(guestReview());
    const snapshot = reviews.toSnapshot();
    const rebuilt = StayReviews.fromSnapshot({ ...snapshot, version: 1 });
    expect(rebuilt.toSnapshot()).toEqual({ ...snapshot, version: 1 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => StayReviews.fromSnapshot({ ...snapshot, guest: { ...snapshot.guest!, rating: 9 } })).toThrow();
    expect(() =>
      StayReviews.fromSnapshot({ ...snapshot, traveller: { ...snapshot.traveller!, cleanliness: 0 } }),
    ).toThrow();
  });
});

describe('the review window and the publication of a stay’s reviews', () => {
  it('is the 14 days after the check-out, and the window closing publishes what is written the day after them', () => {
    expect(addDays('2026-11-10', 14)).toBe('2026-11-24');
    expect(isInReviewWindow('2026-11-10', '2026-11-24')).toBe(true);
    expect(isInReviewWindow('2026-11-10', '2026-11-25')).toBe(false);
    expect(isPublished('2026-11-10', '2026-11-24', false)).toBe(false);
    expect(isPublished('2026-11-10', '2026-11-25', false)).toBe(true);
  });

  it('publishes the two reviews of a stay together: once both are written, before the window closes', () => {
    expect(isPublished('2026-11-10', '2026-11-12', true)).toBe(true);
    expect(isPublished('2026-11-10', '2026-11-12', false)).toBe(false);
  });
});
