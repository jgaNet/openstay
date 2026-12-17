import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { LocalTipsSetEvent } from './ListingEvents';

const description = ListingDescription.create({
  title: 'Case créole face au lagon',
  city: 'Saint-Gilles-les-Bains',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;
const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const draft = () => {
  const listing = Listing.create({ hostId: host, description });
  listing.pullDomainEvents();
  return listing;
};
const TIPS = 'The bakery on the square opens at 7am; bus 2 to the beach stops 200 m away.';

describe('a listing’s local tips (feature local-tips)', () => {
  it('are none until its host side writes them, then the text written, and the fact is recorded', () => {
    const listing = draft();
    expect(listing.localTips).toBeNull();

    expect(listing.setLocalTips(asHost, `  ${TIPS}  `).isSuccess()).toBe(true);
    expect(listing.localTips?.text).toBe(TIPS);
    const events = listing.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(LocalTipsSetEvent);
    expect(events[0].payload).toEqual({ listingId: listing._id.value });
  });

  it('refuses InvalidLocalTips for an empty or too long text, and keeps what was written', () => {
    const listing = draft();
    listing.setLocalTips(asHost, TIPS);
    listing.pullDomainEvents();

    for (const wrong of ['', '   ', 'x'.repeat(4001)]) {
      expect(listing.setLocalTips(asHost, wrong).error?.type).toBe('InvalidLocalTips');
    }
    expect(listing.localTips?.text).toBe(TIPS);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('refuses anyone but the host side, and an archived listing', () => {
    const listing = draft();
    expect(listing.setLocalTips({ id: new Id('stranger'), managesOrganisation: false }, TIPS).error?.type).toBe(
      'NotYourListing',
    );
    listing.archive(asHost);
    expect(listing.setLocalTips(asHost, TIPS).error?.type).toBe('ListingIsArchived');
    expect(listing.localTips).toBeNull();
  });

  it('keeps them through the snapshot, records nothing when read back, and throws on corrupted ones', () => {
    const listing = draft();
    listing.setLocalTips(asHost, TIPS);
    expect(listing.toSnapshot().localTips).toBe(TIPS);

    const read = Listing.fromSnapshot(listing.toSnapshot());
    expect(read.localTips?.text).toBe(TIPS);
    expect(read.pullDomainEvents()).toEqual([]);
    expect(Listing.fromSnapshot({ ...listing.toSnapshot(), localTips: null }).localTips).toBeNull();
    expect(Listing.fromSnapshot({ ...listing.toSnapshot(), localTips: undefined }).localTips).toBeNull();
    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), localTips: '' })).toThrow();
  });
});
