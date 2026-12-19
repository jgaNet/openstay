import { APPRECIATIONS } from './Appreciation';
import { StayReviews } from './StayReviews';
import { addDays, isInReviewWindow, isPublished } from './ReviewWindow';
import { GuestReviewedEvent, ReviewRepliedEvent, StayReviewedEvent } from './StayReviewEvents';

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

  it('is taken from the day of the check-out (ADR 186), and refused before it and once the 14 days after it are over', () => {
    expect(
      opened()
        .reviewByTraveller(travellerReview({ today: '2026-11-10' }))
        .isSuccess(),
    ).toBe(true);
    expect(opened().reviewByTraveller(travellerReview({ today: '2026-11-09' })).error!.type).toBe(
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
    expect(opened().reviewByTraveller(travellerReview({ comment: 'Too short.' })).error!.type).toBe(
      'COMMENT_TOO_SHORT',
    );
    expect(opened().reviewByTraveller(travellerReview({ comment: 'x'.repeat(2001) })).error!.type).toBe(
      'COMMENT_TOO_LONG',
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
    expect(
      opened()
        .reviewByGuest(guestReview({ today: '2026-11-10' }))
        .isSuccess(),
    ).toBe(true);
    expect(opened().reviewByGuest(guestReview({ today: '2026-11-09' })).error!.type).toBe('OutsideReviewWindow');
    expect(opened().reviewByGuest(guestReview({ today: '2026-11-25' })).error!.type).toBe('OutsideReviewWindow');
    expect(opened().reviewByGuest(guestReview({ rating: 0 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByGuest(guestReview({ rating: 5.5 })).error!.type).toBe('InvalidRating');
    expect(opened().reviewByGuest(guestReview({ comment: 'Short.' })).error!.type).toBe('COMMENT_TOO_SHORT');
  });
});

describe('StayReviews: the host gives the guest an appreciation (ADR 146)', () => {
  it('keeps one appreciation of the closed list, or none', () => {
    const given = opened();
    expect(given.reviewByGuest(guestReview({ appreciation: 'bon-vivant' })).isFailure()).toBe(false);
    expect(given.toSnapshot().guest).toMatchObject({ appreciation: 'bon-vivant' });
    const none = opened();
    none.reviewByGuest(guestReview());
    expect(none.toSnapshot().guest).toMatchObject({ appreciation: null });
    for (const each of APPRECIATIONS)
      expect(
        opened()
          .reviewByGuest(guestReview({ appreciation: each }))
          .isFailure(),
      ).toBe(false);
    expect(APPRECIATIONS).toHaveLength(16);
  });

  it('refuses a word that is not in the list, and writes nothing', () => {
    const reviews = opened();
    expect(reviews.reviewByGuest(guestReview({ appreciation: 'rude' })).error!.type).toBe('UnknownAppreciation');
    expect(reviews.reviewByGuest(guestReview({ appreciation: 'Fun' })).error!.type).toBe('UnknownAppreciation');
    expect(reviews.toSnapshot().guest).toBeNull();
    expect(reviews.pullDomainEvents()).toEqual([]);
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
  it('is the check-out day and the 14 days after it, and the window closing publishes what is written the day after them', () => {
    expect(addDays('2026-11-10', 14)).toBe('2026-11-24');
    expect(isInReviewWindow('2026-11-10', '2026-11-09')).toBe(false);
    expect(isInReviewWindow('2026-11-10', '2026-11-10')).toBe(true);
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

const REPLY = 'Thank you, we are glad the flat was clean and will keep it that way.';

function replyTo(reviewId: string, overrides: Record<string, unknown> = {}) {
  return {
    reviewId,
    authorId: 'host-1',
    today: '2026-11-12',
    at: new Date('2026-11-12T10:00:00Z'),
    text: REPLY,
    ...overrides,
  };
}

/** Both reviews of the stay written: the traveller's on the 11th, the host's on the 12th, so the stay is published on the 12th. */
function bothWritten(): { reviews: StayReviews; travellerReviewId: string; guestReviewId: string } {
  const reviews = opened();
  const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
  const guestReviewId = reviews.reviewByGuest(guestReview()).data!;
  reviews.pullDomainEvents();
  return { reviews, travellerReviewId, guestReviewId };
}

describe('StayReviews: the host replies to the traveller’s review', () => {
  it('is written once the stay’s reviews are published, on the traveller’s review, and records the reply', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId)).isFailure()).toBe(false);
    expect(reviews.toSnapshot().traveller!.reply).toEqual({ text: REPLY, createdAt: '2026-11-12T10:00:00.000Z' });
    const events = reviews.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(ReviewRepliedEvent);
    expect(events[0].payload).toEqual({ reviewId: travellerReviewId, bookingId: 'booking-1', authorId: 'host-1' });
  });

  it('is written once the window has closed, when the guest review was never written', () => {
    const reviews = opened();
    const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { today: '2026-11-12' })).error!.type).toBe(
      'ReviewNotPublished',
    );
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { today: '2026-11-25' })).isFailure()).toBe(false);
  });

  it('is refused before the stay’s reviews are published', () => {
    const reviews = opened();
    const travellerReviewId = reviews.reviewByTraveller(travellerReview()).data!;
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { today: '2026-11-24' })).error!.type).toBe(
      'ReviewNotPublished',
    );
    expect(reviews.toSnapshot().traveller!.reply).toBeNull();
    expect(reviews.pullDomainEvents()).toHaveLength(1);
  });

  it('is refused for the guest review: a host’s review of a guest has no reply', () => {
    const { reviews, guestReviewId } = bothWritten();
    expect(reviews.replyToTravellerReview(replyTo(guestReviewId)).error!.type).toBe('ReviewNotReplyable');
    expect(reviews.replyToTravellerReview(replyTo('unknown-review')).error!.type).toBe('ReviewNotReplyable');
  });

  it('is refused for a second reply: one reply, which never changes', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId)).isFailure()).toBe(false);
    expect(
      reviews.replyToTravellerReview(replyTo(travellerReviewId, { text: 'A second reply, which must not replace it.' }))
        .error!.type,
    ).toBe('ReviewAlreadyReplied');
    expect(reviews.toSnapshot().traveller!.reply!.text).toBe(REPLY);
  });

  it('holds its text to 20 to 2,000 characters', () => {
    const { reviews, travellerReviewId } = bothWritten();
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { text: 'x'.repeat(19) })).error!.type).toBe(
      'COMMENT_TOO_SHORT',
    );
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { text: 'x'.repeat(2001) })).error!.type).toBe(
      'COMMENT_TOO_LONG',
    );
    expect(reviews.replyToTravellerReview(replyTo(travellerReviewId, { text: 'x'.repeat(2000) })).isFailure()).toBe(
      false,
    );
  });

  it('is rebuilt from storage with its reply and records nothing', () => {
    const { reviews, travellerReviewId } = bothWritten();
    reviews.replyToTravellerReview(replyTo(travellerReviewId));
    reviews.pullDomainEvents();
    const snapshot = reviews.toSnapshot();
    const rebuilt = StayReviews.fromSnapshot({ ...snapshot, version: 1 });
    expect(rebuilt.toSnapshot().traveller!.reply).toEqual(snapshot.traveller!.reply);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(rebuilt.listingId).toBe('listing-1');
  });
});
