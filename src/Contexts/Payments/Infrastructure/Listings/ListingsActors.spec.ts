import { ListingsActors, MembershipsOf } from '@Contexts/Payments/Infrastructure/Listings/ListingsActors';
import { IListingTermsQueries, ListingTermsRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';

const listing = (overrides: Partial<ListingTermsRecord> = {}): ListingTermsRecord =>
  ({
    id: 'listing-1',
    hostId: 'host-1',
    organisationId: 'org-1',
    status: 'published',
    ...overrides,
  }) as ListingTermsRecord;

/** Listings' read side, answering the listing only to a viewer who sees it, as the rule of visibleTerms says. */
const listings = (found: ListingTermsRecord | undefined): IListingTermsQueries =>
  ({ visibleTerms: async () => found }) as unknown as IListingTermsQueries;

const memberships = (rows: { organisationId: string; permission: string }[]): MembershipsOf => ({
  membershipsOf: async () => rows,
});

describe('the standing of an account on a listing', () => {
  it('is host for the listing’s host, manager or viewer for a member of its organisation, and nothing for anyone else', async () => {
    const hosted = new ListingsActors(listings(listing()), memberships([]));
    expect(await hosted.standingOn('listing-1', 'host-1')).toBe('host');

    const managed = new ListingsActors(
      listings(listing()),
      memberships([{ organisationId: 'org-1', permission: 'manager' }]),
    );
    expect(await managed.standingOn('listing-1', 'manager-1')).toBe('manager');

    const viewed = new ListingsActors(
      listings(listing()),
      memberships([{ organisationId: 'org-1', permission: 'viewer' }]),
    );
    expect(await viewed.standingOn('listing-1', 'viewer-1')).toBe('viewer');

    const elsewhere = new ListingsActors(
      listings(listing()),
      memberships([{ organisationId: 'org-2', permission: 'manager' }]),
    );
    expect(await elsewhere.standingOn('listing-1', 'manager-of-another')).toBeUndefined();

    const stranger = new ListingsActors(listings(listing()), memberships([]));
    expect(await stranger.standingOn('listing-1', 'stranger')).toBeUndefined();
  });

  it('has no standing on a listing the account does not see, and none on a listing its host keeps alone', async () => {
    const unseen = new ListingsActors(
      listings(undefined),
      memberships([{ organisationId: 'org-1', permission: 'manager' }]),
    );
    expect(await unseen.standingOn('listing-1', 'manager-1')).toBeUndefined();

    const alone = new ListingsActors(
      listings(listing({ organisationId: null })),
      memberships([{ organisationId: 'org-1', permission: 'manager' }]),
    );
    expect(await alone.standingOn('listing-1', 'manager-1')).toBeUndefined();
  });
});
