import { canBeSeenBy } from './ListingVisibility';
import { ListingStatus } from './ListingStatus';

describe('canBeSeenBy', () => {
  it('shows a published listing to anyone, signed in or not', () => {
    expect(canBeSeenBy({ status: ListingStatus.PUBLISHED, hostId: 'host' }, undefined, false)).toBe(true);
    expect(canBeSeenBy({ status: ListingStatus.PUBLISHED, hostId: 'host' }, 'someone', false)).toBe(true);
  });

  it('shows any other state to its host alone', () => {
    for (const status of [ListingStatus.DRAFT, ListingStatus.SUSPENDED, ListingStatus.ARCHIVED]) {
      expect(canBeSeenBy({ status, hostId: 'host' }, 'host', false)).toBe(true);
      expect(canBeSeenBy({ status, hostId: 'host' }, 'someone', false)).toBe(false);
      expect(canBeSeenBy({ status, hostId: 'host' }, undefined, false)).toBe(false);
    }
  });
});
