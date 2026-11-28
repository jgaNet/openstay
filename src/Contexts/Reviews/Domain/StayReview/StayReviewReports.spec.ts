import { StayReviews } from './StayReviews';
import { ReviewReportedEvent } from './StayReviewEvents';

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

function travellerReview() {
  return {
    authorId: 'traveller-1',
    tookPlace: true,
    today: '2026-11-11',
    at: new Date('2026-11-11T09:00:00Z'),
    cleanliness: 5,
    accuracy: 4,
    communication: 5,
    comment: COMMENT,
  };
}

function guestReview() {
  return {
    authorId: 'host-1',
    tookPlace: true,
    today: '2026-11-12',
    at: new Date('2026-11-12T09:00:00Z'),
    rating: 4,
    comment: COMMENT,
  };
}

/** A report of `reviewId` by `reporterId` on `today`; the report's instant is that day, at ten. */
const report = (reviews: StayReviews, reviewId: string, reporterId: string, today = '2026-11-12', reason = REASON) =>
  reviews.reportReview({ reviewId, reporterId, today, at: new Date(`${today}T10:00:00Z`), reason });

function bothWritten() {
  const reviews = opened();
  const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
  const guestReviewId = reviews.reviewByGuest(guestReview()).data!;
  reviews.pullDomainEvents();
  return { reviews, travellerReviewId, guestReviewId };
}

describe('StayReviews: a published review is reported', () => {
  it('is reported by an account other than its author, and records the report with the id it is born with', () => {
    const { reviews, travellerReviewId } = bothWritten();
    const reported = report(reviews, travellerReviewId, 'host-2');
    expect(reported.isSuccess()).toBe(true);

    const [event] = reviews.pullDomainEvents() as ReviewReportedEvent[];
    expect(event).toBeInstanceOf(ReviewReportedEvent);
    expect(event.payload).toEqual({
      reportId: reported.data,
      reviewId: travellerReviewId,
      reviewKind: 'stay',
      bookingId: 'booking-1',
      authorId: 'traveller-1',
      reporterId: 'host-2',
      reason: REASON,
      reportedAt: '2026-11-12T10:00:00.000Z',
    });
  });

  it('tells the kind of a guest review as guest, with its author', () => {
    const { reviews, guestReviewId } = bothWritten();
    expect(report(reviews, guestReviewId, 'traveller-1').isSuccess()).toBe(true);
    const [event] = reviews.pullDomainEvents() as ReviewReportedEvent[];
    expect(event.payload).toMatchObject({ reviewId: guestReviewId, reviewKind: 'guest', authorId: 'host-1' });
  });

  it('is reported once by each account: a second report by the same account is refused, another account may report', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(report(reviews, travellerReviewId, 'host-2').isSuccess()).toBe(true);
    expect(report(reviews, travellerReviewId, 'host-2').error!.type).toBe('ReviewAlreadyReported');
    expect(report(reviews, travellerReviewId, 'host-3').isSuccess()).toBe(true);
    expect(reviews.toSnapshot().reports).toHaveLength(2);
  });

  it('is refused for the author of the review, a traveller of their own stay and a host of their own guest review', () => {
    const { reviews, travellerReviewId, guestReviewId } = bothWritten();
    expect(report(reviews, travellerReviewId, 'traveller-1').error!.type).toBe('CannotReportThisReview');
    expect(report(reviews, guestReviewId, 'host-1').error!.type).toBe('CannotReportThisReview');
  });

  it('is refused for a reason out of 1 to 500 characters, and nothing is recorded', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(report(reviews, travellerReviewId, 'host-2', '2026-11-12', '').error!.type).toBe(
      'InvalidReviewReportReason',
    );
    expect(report(reviews, travellerReviewId, 'host-2', '2026-11-12', 'a'.repeat(501)).error!.type).toBe(
      'InvalidReviewReportReason',
    );
    expect(report(reviews, travellerReviewId, 'host-2', '2026-11-12', 'a'.repeat(500)).isSuccess()).toBe(true);
  });

  it('is a not-found for a review the stay does not have', () => {
    const { reviews } = bothWritten();
    expect(report(reviews, 'no-such-review', 'host-2').error!.type).toBe('NotFound');
  });
});

describe('StayReviews: a review that is not published', () => {
  it('does not exist for anyone but its author: for another account it is a not-found, and its author reports none of it', () => {
    const reviews = opened();
    const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
    expect(report(reviews, travellerReviewId, 'host-2', '2026-11-11').error!.type).toBe('NotFound');
    expect(report(reviews, travellerReviewId, 'traveller-1', '2026-11-11').error!.type).toBe('CannotReportThisReview');
  });

  it('is reported by another account once the window has closed and it is published alone', () => {
    const reviews = opened();
    const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
    expect(report(reviews, travellerReviewId, 'host-2', '2026-11-25').isSuccess()).toBe(true);
  });
});

describe('StayReviews: the reports are kept with the stay', () => {
  it('are rebuilt from storage in the order they were made, and a refused report changes nothing', () => {
    const { reviews, travellerReviewId } = bothWritten();
    const first = report(reviews, travellerReviewId, 'host-2').data!;
    const second = report(reviews, travellerReviewId, 'host-3').data!;
    const before = reviews.toSnapshot();
    report(reviews, travellerReviewId, 'host-3');
    expect(reviews.toSnapshot()).toEqual(before);

    const rebuilt = StayReviews.fromSnapshot({ ...before, version: 1 });
    expect(rebuilt.toSnapshot().reports.map(each => each.id)).toEqual([first, second]);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
