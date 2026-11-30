import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { ListingsVerification } from './ListingsVerification';

const listing = (id: string, hostId: string, verifiedAt: string | null) => ({ id, hostId, verifiedAt }) as ListingView;

function over(listings: ListingView[]): ListingsVerification {
  const queries = {
    findView: async (id: string) => listings.find(it => it.id === id) ?? null,
    findByHost: async (hostId: string) => listings.filter(it => it.hostId === hostId),
  } as unknown as IListingQueries;
  return new ListingsVerification(queries);
}

describe('ListingsVerification (the trusted direct transfer)', () => {
  const adapter = over([
    listing('verified', 'host-1', '2026-11-20T10:00:00.000Z'),
    listing('plain', 'host-1', null),
    listing('other', 'host-2', null),
  ]);

  it('reads a listing as verified while its verifiedAt is set, and no listing as not', async () => {
    expect(await adapter.isVerified('verified')).toBe(true);
    expect(await adapter.isVerified('plain')).toBe(false);
    expect(await adapter.isVerified('missing')).toBe(false);
  });

  it('reads a host as having a verified listing when one of theirs is', async () => {
    expect(await adapter.hasVerifiedListing('host-1')).toBe(true);
    expect(await adapter.hasVerifiedListing('host-2')).toBe(false);
    expect(await adapter.hasVerifiedListing('host-3')).toBe(false);
  });
});
