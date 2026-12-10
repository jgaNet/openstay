import { Id } from '@Architecture/Domain';

import { BookingMode } from './BookingMode';
import { CityRegistrationRule } from './CityRegistrationRule';
import { FreeHosting } from './FreeHosting';
import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingStatus } from './ListingStatus';

/**
 * A listing hosted for free (the free-hosting storm): no price is asked, a stay is always a request, it is at most 1 to 14 nights,
 * 3 by default, and no city asks it a registration number.
 */
const describe_ = (nightlyPrice?: number | null) =>
  ListingDescription.create({
    title: 'A sofa by the harbour',
    city: 'Lisbon',
    capacity: 1,
    nightlyPrice,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const at = new Date('2027-05-01T09:00:00.000Z');
const lisbon = CityRegistrationRule.create({ required: true, pattern: '[A-Z]{2}\\d{3}' }).data as CityRegistrationRule;
const free = (maxNights?: unknown) => FreeHosting.create(maxNights).data as FreeHosting;

function drafted(nightlyPrice?: number | null): Listing {
  const listing = Listing.create({ hostId: host, description: describe_(nightlyPrice) });
  listing.pullDomainEvents();
  return listing;
}

describe('FreeHosting', () => {
  it('takes 3 nights when its host says none, and 1 to 14 nights when they do', () => {
    expect(FreeHosting.create(undefined).data?.maxNights).toBe(3);
    expect(FreeHosting.create(null).data?.maxNights).toBe(3);
    expect(FreeHosting.create(1).data?.maxNights).toBe(1);
    expect(FreeHosting.create(14).data?.maxNights).toBe(14);
  });

  it.each([0, 15, 2.5, '3'])('refuses %p nights with InvalidFreeStayLength', maxNights => {
    expect(FreeHosting.create(maxNights).error?.type).toBe('InvalidFreeStayLength');
  });
});

describe('Listing hosted for free', () => {
  it('is drafted without a price, and a paid one is not published without one (NightlyPriceMissing)', () => {
    const listing = drafted(null);

    expect(listing.toSnapshot().nightlyPrice).toBeNull();
    expect(listing.publish(asHost, CityRegistrationRule.unset(), at).error?.type).toBe('NightlyPriceMissing');
  });

  it('is made free by its host: on request from then on, with its longest stay, and records it', () => {
    const listing = drafted(null);

    expect(listing.setFreeHosting(asHost, free(5)).isSuccess()).toBe(true);

    expect(listing.freeHosting?.maxNights).toBe(5);
    expect(listing.toSnapshot().bookingMode).toBe('request');
    expect(listing.toSnapshot().freeMaxNights).toBe(5);
    expect(listing.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'FreeHostingSetEvent',
        payload: { listingId: listing._id.value, free: true, maxNights: 5, cardRequired: false },
      }),
    ]);
  });

  it('is published with no price, and with no registration number where the city asks one of a let', () => {
    const listing = drafted(null);
    listing.setFreeHosting(asHost, free());

    expect(listing.publish(asHost, lisbon, at).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
  });

  it('stays on request: an instant mode is refused with FreeListingIsOnRequest', () => {
    const listing = drafted(12000);
    listing.setFreeHosting(asHost, free());

    expect(listing.setBookingMode(asHost, BookingMode.create('instant').data as BookingMode).error?.type).toBe(
      'FreeListingIsOnRequest',
    );
  });

  it('is let for a price again only with a nightly price (NightlyPriceMissing)', () => {
    const priceless = drafted(null);
    priceless.setFreeHosting(asHost, free());
    expect(priceless.setFreeHosting(asHost, null).error?.type).toBe('NightlyPriceMissing');

    const priced = drafted(12000);
    priced.setFreeHosting(asHost, free());
    expect(priced.setFreeHosting(asHost, null).isSuccess()).toBe(true);
    expect(priced.freeHosting).toBeNull();
    expect(priced.toSnapshot().freeMaxNights).toBeNull();
  });

  it('keeps a published paid listing priced: a description without a price is refused (NightlyPriceMissing)', () => {
    const listing = drafted(12000);
    listing.publish(asHost, CityRegistrationRule.unset(), at);

    expect(listing.describe(asHost, describe_(null)).error?.type).toBe('NightlyPriceMissing');
  });

  it('is made free by its host only, and never once archived', () => {
    const listing = drafted(null);
    expect(listing.setFreeHosting(stranger, free()).isFailure()).toBe(true);

    listing.archive(asHost);
    expect(listing.setFreeHosting(asHost, free()).error?.type).toBe('ListingIsArchived');
  });

  it('asks the traveller for a verified card, never charged, only when its host says so', () => {
    const listing = drafted(null);
    listing.setFreeHosting(asHost, FreeHosting.create(4, true).data as FreeHosting);

    expect(listing.freeHosting?.cardRequired).toBe(true);
    expect(listing.toSnapshot().freeCardRequired).toBe(true);
    expect(listing.pullDomainEvents().at(-1)?.payload).toMatchObject({ maxNights: 4, cardRequired: true });
    expect(free().cardRequired).toBe(false);
  });

  it('comes back from storage as it was stored, free or not', () => {
    const listing = drafted(null);
    listing.setFreeHosting(asHost, FreeHosting.create(7, true).data as FreeHosting);

    const again = Listing.fromSnapshot(listing.toSnapshot());
    expect(again.freeHosting?.maxNights).toBe(7);
    expect(again.freeHosting?.cardRequired).toBe(true);
    expect(Listing.fromSnapshot({ ...listing.toSnapshot(), freeMaxNights: null }).freeHosting).toBeNull();
    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), freeMaxNights: 40 })).toThrow();
  });
});
