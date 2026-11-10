import { StayReviews } from './StayReviews';
import { addDays, isInReviewWindow, isPublished } from './ReviewWindow';
import { StayReviewedEvent } from './StayReviewEvents';

const COMMENT = 'The flat was clean and the host answered at once.';

function review(overrides: Partial<Parameters<typeof StayReviews.create>[0]> = {}) {
  return StayReviews.create({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    authorId: 'traveller-1',
    checkOut: '2026-11-10',
    tookPlace: true,
    today: '2026-11-11',
    at: new Date('2026-11-11T09:00:00Z'),
    cleanliness: 5,
    accuracy: 4,
    communication: 5,
    comment: COMMENT,
    ...overrides,
  });
}

describe('StayReviews', () => {
  it('is written by the traveller of a stay that took place, in the window after its check-out', () => {
    const written = review();
    expect(written.isFailure()).toBe(false);
    expect(written.data!.bookingId).toBe('booking-1');
    expect(written.data!.toSnapshot()).toMatchObject({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      authorId: 'traveller-1',
      checkOut: '2026-11-10',
      cleanliness: 5,
      accuracy: 4,
      communication: 5,
      comment: COMMENT,
      createdAt: '2026-11-11T09:00:00.000Z',
      version: 0,
    });
  });

  it('records the StayReviewed fact with the review it was made as', () => {
    const written = review().data!;
    const events = written.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(StayReviewedEvent);
    expect(written.reviewId).toBeTruthy();
  });

  it('is refused for a stay that did not take place', () => {
    const refused = review({ tookPlace: false });
    expect(refused.isFailure()).toBe(true);
    expect(refused.error!.type).toBe('StayDidNotTakePlace');
  });

  it('is refused the day of the check-out, and once the 14 days after it are over', () => {
    expect(review({ today: '2026-11-10' }).error!.type).toBe('OutsideReviewWindow');
    expect(review({ today: '2026-11-24' }).isFailure()).toBe(false);
    expect(review({ today: '2026-11-25' }).error!.type).toBe('OutsideReviewWindow');
  });

  it('is refused for a rating that is not a whole number from 1 to 5, and for a comment out of 20 to 2,000 characters', () => {
    expect(review({ cleanliness: 0 }).error!.type).toBe('InvalidRating');
    expect(review({ accuracy: 6 }).error!.type).toBe('InvalidRating');
    expect(review({ communication: 3.5 }).error!.type).toBe('InvalidRating');
    expect(review({ comment: 'Too short.' }).error!.type).toBe('InvalidComment');
    expect(review({ comment: 'x'.repeat(2001) }).error!.type).toBe('InvalidComment');
    expect(review({ comment: 'x'.repeat(20) }).isFailure()).toBe(false);
    expect(review({ comment: 'x'.repeat(2000) }).isFailure()).toBe(false);
  });

  it('is rebuilt from storage without a new fact, and corrupted storage is a programming error', () => {
    const snapshot = review().data!.toSnapshot();
    const rebuilt = StayReviews.fromSnapshot({ ...snapshot, version: 1 });
    expect(rebuilt.toSnapshot()).toEqual({ ...snapshot, version: 1 });
    expect(() => StayReviews.fromSnapshot({ ...snapshot, cleanliness: 9 })).toThrow();
  });
});

describe('the review window', () => {
  it('is the 14 days after the check-out, and a review is published the day after them', () => {
    expect(addDays('2026-11-10', 14)).toBe('2026-11-24');
    expect(isInReviewWindow('2026-11-10', '2026-11-24')).toBe(true);
    expect(isInReviewWindow('2026-11-10', '2026-11-25')).toBe(false);
    expect(isPublished('2026-11-10', '2026-11-24')).toBe(false);
    expect(isPublished('2026-11-10', '2026-11-25')).toBe(true);
  });
});
