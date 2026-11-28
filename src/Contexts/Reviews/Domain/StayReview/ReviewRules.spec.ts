import { REVIEW_RULES, checkReportReason, firstBrokenRule } from './ReviewRules';
import { StayReviews } from './StayReviews';

/** A text that breaks no rule, with `extra` after it: it is 24 characters before `extra`. */
const withText = (extra: string) => `A calm stay, thank you. ${extra}`;

describe('the published rules', () => {
  it('are a comment of 20 to 2,000 characters that carries no contact details and no links', () => {
    expect(REVIEW_RULES).toEqual({ minLength: 20, maxLength: 2000, forbidden: ['contact-details', 'links'] });
  });

  it('count the characters as written, spaces included', () => {
    expect(firstBrokenRule('x'.repeat(19))).toBe('COMMENT_TOO_SHORT');
    expect(firstBrokenRule(`${'x'.repeat(19)} `)).toBeNull();
    expect(firstBrokenRule('x'.repeat(2000))).toBeNull();
    expect(firstBrokenRule('x'.repeat(2001))).toBe('COMMENT_TOO_LONG');
  });
});

describe('contact details', () => {
  it.each(['anna.b@mail.example.com', 'a_b%c+d-e@host.io', 'write to me: anna@example.org'])(
    'refuses an email address (%s)',
    email => {
      expect(firstBrokenRule(withText(email))).toBe('CONTACT_DETAILS');
    },
  );

  it.each(['+33 6 12 34 56 78', '06.12.34.56.78', '0612345678', 'call 061234567 after six'])(
    'refuses a phone number (%s)',
    phone => {
      expect(firstBrokenRule(withText(phone))).toBe('CONTACT_DETAILS');
    },
  );

  it('does not take a date for a phone number, nor a number of fewer than nine digits', () => {
    expect(firstBrokenRule(withText('We stayed from 2026-12-01 to 2026-12-04.'))).toBeNull();
    expect(firstBrokenRule(withText('Room 06123456 was fine.'))).toBeNull();
  });
});

describe('links', () => {
  it.each(['see https://example.com', 'HTTP://example.com/x', 'a page at www.example.com', 'WWW.EXAMPLE.COM'])(
    'refuses a link (%s)',
    link => {
      expect(firstBrokenRule(withText(link))).toBe('LINK');
    },
  );
});

describe('the first rule broken', () => {
  it('is named in the order the rules are: length, contact details, then links', () => {
    expect(firstBrokenRule('www.x.io 0612345678')).toBe('COMMENT_TOO_SHORT');
    expect(firstBrokenRule(withText('call 0612345678 or see www.x.io'))).toBe('CONTACT_DETAILS');
    expect(firstBrokenRule(withText('see www.x.io and https://y.io'))).toBe('LINK');
    expect(firstBrokenRule(`${'x'.repeat(2001)} 0612345678`)).toBe('COMMENT_TOO_LONG');
  });
});

describe('a refused comment is not written', () => {
  const opened = () =>
    StayReviews.open({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      travellerId: 'traveller-1',
      checkOut: '2026-11-10',
    });
  const review = (comment: string) => ({
    authorId: 'traveller-1',
    tookPlace: true,
    today: '2026-11-11',
    at: new Date('2026-11-11T09:00:00Z'),
    cleanliness: 5,
    accuracy: 5,
    communication: 5,
    comment,
  });

  it('names the rule, and the traveller may write the review after it', () => {
    const reviews = opened();
    expect(reviews.reviewByTraveller(review(withText('See www.example.com'))).error!.type).toBe('LINK');
    expect(reviews.toSnapshot().traveller).toBeNull();
    expect(reviews.reviewByTraveller(review(withText('A kind host.'))).isSuccess()).toBe(true);
  });
});

describe('the reason for reporting a review', () => {
  it('is 1 to 500 characters, as written', () => {
    expect(checkReportReason('').isFailure()).toBe(true);
    expect(checkReportReason('a'.repeat(500)).isSuccess()).toBe(true);
    expect(checkReportReason('a'.repeat(501)).isFailure()).toBe(true);
  });
});
