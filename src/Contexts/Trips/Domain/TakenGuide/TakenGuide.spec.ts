import { GuideOffered } from './DTOs';
import { TakenGuide } from './TakenGuide';
import { SharedGuideLeftEvent, SharedGuideTakenEvent } from './TakenGuideEvents';

const AT = new Date('2026-12-30T08:00:00Z');
const SHARED: GuideOffered = { id: 'G1', tripId: 'T-other', sourceId: 'card-1', shared: true };

const take = (over: Partial<Parameters<typeof TakenGuide.take>[0]> = {}) =>
  TakenGuide.take({
    tripId: 'T1',
    visitId: 'V1',
    visitSourceId: 'card-1',
    ownGuide: false,
    guide: SHARED,
    by: 'account-1',
    at: AT,
    ...over,
  });

describe('TakenGuide: a visit that follows a guide another trip shared (ADR 242)', () => {
  it('is taken for a visit of the same card that has no guide of its own, and records it', () => {
    const taken = take();
    expect(taken.isSuccess()).toBe(true);
    if (taken.isFailure()) return;
    expect(taken.data.toSnapshot()).toMatchObject({ tripId: 'T1', visitId: 'V1', guideId: 'G1', takenBy: 'account-1' });
    expect(taken.data.pullDomainEvents().map(e => e.constructor)).toEqual([SharedGuideTakenEvent]);
  });

  it('is refused for a visit kept from no card, one with a guide of its own, a guide not shared, or of another card', () => {
    expect(take({ visitSourceId: null }).error?.type).toBe('VisitWithoutCard');
    expect(take({ ownGuide: true }).error?.type).toBe('VisitHasGuide');
    expect(take({ guide: { ...SHARED, shared: false } }).error?.type).toBe('GuideNotShared');
    expect(take({ guide: { ...SHARED, sourceId: 'card-2' } }).error?.type).toBe('GuideOfAnotherCard');
  });

  it('is left once, and its repository then deletes it', () => {
    const taken = take();
    if (taken.isFailure()) throw new Error(taken.error.message);
    taken.data.pullDomainEvents();
    taken.data.stopFollowing({ by: 'account-1', at: AT });
    taken.data.stopFollowing({ by: 'account-1', at: AT });
    expect(taken.data.left).toBe(true);
    expect(taken.data.pullDomainEvents().map(e => e.constructor)).toEqual([SharedGuideLeftEvent]);
  });
});
