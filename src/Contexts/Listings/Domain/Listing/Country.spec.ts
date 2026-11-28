import { Id } from '@Architecture/Domain';

import { Country } from './Country';
import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { VerificationNote } from './VerificationNote';

const description = () =>
  ListingDescription.create({
    title: 'A flat by the harbour',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const admin = new Id('admin-1');
const note = VerificationNote.create('Checked the address against the deeds').data as VerificationNote;
const at = new Date('2026-05-01T09:00:00.000Z');
const country = (code: string) => Country.create(code).data as Country;

describe('Country (feature 84)', () => {
  it('accepts each listed code in capitals, and refuses any other, or one in lower case', () => {
    const listed = ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JP', 'LU', 'NL', 'PT', 'US'];
    for (const code of listed) expect(Country.create(code).isSuccess()).toBe(true);

    for (const code of ['fr', 'Fr', 'XX', 'FRA', '', null, undefined, 33]) {
      expect(Country.create(code).isFailure()).toBe(true);
    }
  });

  it('is France by default, for a listing made without one and for one made before countries', () => {
    expect(Country.unset().code).toBe('FR');
    expect(Listing.create({ hostId: host, description: description() }).country.code).toBe('FR');
  });
});

describe('Listing country (feature 84)', () => {
  it('is drafted in the country given, and is set by its host and kept in its snapshot', () => {
    const listing = Listing.create({ hostId: host, description: description(), country: country('PT') });
    expect(listing.country.code).toBe('PT');

    expect(listing.changeCountry(asHost, country('ES')).isSuccess()).toBe(true);
    expect(listing.country.code).toBe('ES');
    expect(listing.toSnapshot().country).toBe('ES');
    expect(Listing.fromSnapshot(listing.toSnapshot()).country.code).toBe('ES');
  });

  it('refuses a change by anyone who is not its host', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    expect(listing.changeCountry(stranger, country('IT')).isFailure()).toBe(true);
    expect(listing.country.code).toBe('FR');
  });

  it('refuses a change once the listing is archived', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.archive(asHost);
    expect(listing.changeCountry(asHost, country('IT')).isFailure()).toBe(true);
    expect(listing.country.code).toBe('FR');
  });

  it('undoes a verification when the country changes, and keeps it when the country is the same', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.verify(note, admin, at);

    expect(listing.changeCountry(asHost, country('FR')).isSuccess()).toBe(true);
    expect(listing.verifiedAt).toEqual(at);

    listing.changeCountry(asHost, country('IT'));
    expect(listing.verifiedAt).toBeNull();
    expect(listing.toSnapshot().verifiedAt).toBeNull();
  });

  it('records that the country was set', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.pullDomainEvents();

    listing.changeCountry(asHost, country('BE'));
    const [recorded] = listing.pullDomainEvents();
    expect(recorded.name).toBe('ListingCountrySetEvent');
    expect(recorded.payload).toEqual({ listingId: expect.any(String) });
  });
});
