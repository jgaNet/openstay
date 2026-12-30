import { GuideRating } from './GuideRating';
import { SharedGuideRatedEvent } from './GuideRatingEvents';

const AT = new Date('2026-12-30T08:00:00Z');
const LATER = new Date('2026-12-30T09:00:00Z');

describe('GuideRating: a person’s stars for a shared guide they took (ADR 242)', () => {
  it('is 1 to 5 whole stars, recorded, and changed at will; the same stars again record nothing', () => {
    const rated = GuideRating.rate({ guideId: 'G1', accountId: 'account-1', stars: 4, at: AT });
    if (rated.isFailure()) throw new Error(rated.error.message);
    const rating = rated.data;
    rating.changeStars({ stars: 4, at: LATER });
    rating.changeStars({ stars: 2, at: LATER });
    expect(rating.toSnapshot()).toMatchObject({ stars: 2, ratedAt: LATER.toISOString() });
    expect(rating.pullDomainEvents().map(e => (e as SharedGuideRatedEvent).payload.stars)).toEqual([4, 2]);
  });

  it('is refused InvalidGuideRating below 1, above 5 or between two stars', () => {
    for (const stars of [0, 6, 3.5]) {
      expect(GuideRating.rate({ guideId: 'G1', accountId: 'account-1', stars, at: AT }).error?.type).toBe(
        'InvalidGuideRating',
      );
    }
    const rated = GuideRating.rate({ guideId: 'G1', accountId: 'account-1', stars: 3, at: AT });
    if (rated.isFailure()) throw new Error(rated.error.message);
    expect(rated.data.changeStars({ stars: 9, at: AT }).error?.type).toBe('InvalidGuideRating');
  });
});
