import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators, OrganisationAccess } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { bookingStandingOf } from '@Contexts/Booking/Application/Access/bookingAccess';

/** A listing as Booking reads it, with only the fields the standing asks about. */
const listingIn = (organisationId: string | undefined): ListingTerms =>
  ({ id: 'listing-1', hostId: 'host-1', organisationId }) as unknown as ListingTerms;

/** Booking's listings as a double: the listing it holds is seen by whoever asks for it. */
const listingsHolding = (held: ListingTerms | undefined): IListingTerms =>
  ({ visibleTo: async () => held }) as unknown as IListingTerms;

/** Booking's Collaborators as a double: each account holds the access named, in each organisation. */
const membersWith = (access: Record<string, OrganisationAccess>): ICollaborators => ({
  accessIn: async accountId => access[accountId],
  organisationsOf: async () => [],
});

const booking = { listingId: 'listing-1', hostId: 'host-1', travellerId: 'traveller-1' };

describe('bookingStandingOf', () => {
  it('names the host, a manager of the listing organisation, the traveller and a viewer, and no one else', async () => {
    const listings = listingsHolding(listingIn('org-1'));
    const members = membersWith({ 'manager-1': 'manager', 'viewer-1': 'viewer' });

    expect(await bookingStandingOf(listings, members, booking, 'host-1')).toBe('host');
    expect(await bookingStandingOf(listings, members, booking, 'manager-1')).toBe('manager');
    expect(await bookingStandingOf(listings, members, booking, 'traveller-1')).toBe('traveller');
    expect(await bookingStandingOf(listings, members, booking, 'viewer-1')).toBe('viewer');
    expect(await bookingStandingOf(listings, members, booking, 'stranger')).toBeUndefined();
  });

  it('names no organisation access for a listing its host keeps alone', async () => {
    const listings = listingsHolding(listingIn(undefined));
    const members = membersWith({ 'manager-1': 'manager' });

    expect(await bookingStandingOf(listings, members, booking, 'manager-1')).toBeUndefined();
    expect(await bookingStandingOf(listings, members, booking, 'traveller-1')).toBe('traveller');
  });

  it('names a traveller who is also a manager as the manager, the one who may decide', async () => {
    const listings = listingsHolding(listingIn('org-1'));
    const members = membersWith({ 'traveller-1': 'manager' });

    expect(await bookingStandingOf(listings, members, booking, 'traveller-1')).toBe('manager');
  });
});
