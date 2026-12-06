import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { Location } from './Location';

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
const reunion = Location.create({ latitude: -21.05, longitude: 55.22 }).data as Location;
const guadeloupe = Location.create({ latitude: 16.24, longitude: -61.53 }).data as Location;
const draft = () => Listing.create({ hostId: host, description });

describe('the time zone a listing’s times are read in (feature arrival-held-payout)', () => {
  it('is its country’s until it is placed, then the one found where it is placed, and follows it when it moves', () => {
    const listing = draft();
    expect([listing.timeZone.name, listing.timeZoneFrom]).toEqual(['Europe/Paris', 'country']);

    listing.locate(asHost, reunion, 'Indian/Reunion');
    expect([listing.timeZone.name, listing.timeZoneFrom, listing.timeZoneSet]).toEqual([
      'Indian/Reunion',
      'location',
      false,
    ]);

    listing.locate(asHost, guadeloupe, 'America/Guadeloupe');
    expect(listing.timeZone.name).toBe('America/Guadeloupe');
  });

  it('keeps the zone its host side set, whatever place it is put at', () => {
    const listing = draft();
    expect(listing.setTimeZone(asHost, 'Indian/Mauritius').isSuccess()).toBe(true);

    listing.locate(asHost, reunion, 'Indian/Reunion');
    expect([listing.timeZone.name, listing.timeZoneFrom, listing.timeZoneSet]).toEqual([
      'Indian/Mauritius',
      'host',
      true,
    ]);
  });

  it('lets its host side correct the zone found at its place', () => {
    const listing = draft();
    listing.locate(asHost, reunion, 'Indian/Reunion');
    listing.setTimeZone(asHost, 'Europe/Paris');
    expect([listing.timeZone.name, listing.timeZoneFrom]).toEqual(['Europe/Paris', 'host']);
  });

  it('is still placed when no zone is found there, or a name that is not one, and keeps the zone it had', () => {
    const listing = draft();
    listing.locate(asHost, reunion, 'Indian/Reunion');

    expect(listing.locate(asHost, guadeloupe, 'Atlantis/Lost').isSuccess()).toBe(true);
    expect(listing.location?.equals(guadeloupe)).toBe(true);
    expect(listing.timeZone.name).toBe('Indian/Reunion');

    expect(listing.locate(asHost, reunion, null).isSuccess()).toBe(true);
    expect(listing.timeZone.name).toBe('Indian/Reunion');
  });

  it('keeps the zone and where it came from through the snapshot', () => {
    const listing = draft();
    listing.locate(asHost, reunion, 'Indian/Reunion');
    const read = Listing.fromSnapshot(listing.toSnapshot());
    expect([read.timeZone.name, read.timeZoneFrom]).toEqual(['Indian/Reunion', 'location']);
    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), timeZoneBy: null })).toThrow();
  });
});
