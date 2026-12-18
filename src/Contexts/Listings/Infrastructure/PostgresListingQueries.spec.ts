import { SETTINGS } from '@SharedKernel/Domain/ListingSettings';
import { SettingCatalogue } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';
import { Currency, CurrencyCode } from '@SharedKernel/Domain/Money';
import { Id } from '@Architecture/Domain';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { AmenityName } from '@SharedKernel/Domain/Amenities';
import { SettingName } from '@SharedKernel/Domain/ListingSettings';

import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { Settings } from '@Contexts/Listings/Domain/Listing/Settings';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { publicLocation } from '@Contexts/Listings/Domain/Listing/LocationAsRead';
import { ListingArea, ListingFilters } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { PostgresListingQueries } from './PostgresListingQueries';
import { PostgresListings } from './PostgresListings';
import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';

/**
 * The contract of Booking's ListingTerms port, held where it is answered: the published listings of a city, in the
 * order the port states (cheapest nightly price, then first published, then id), that take the guests and pass the
 * filters (ADR 15). The filters remove listings and never reorder them.
 */
let database: PostgresDatabase;
let listings: PostgresListings;
let queries: PostgresListingQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  listings = new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z'));
  queries = new PostgresListingQueries(database);
  await database.migrate();
});
afterEach(() => database.close());

const NO_FILTERS: ListingFilters = {
  currency: null,
  maxNightlyPrice: null,
  amenities: [],
  settings: [],
  petsAllowed: false,
};

function description(overrides: { city?: string; capacity?: number; nightlyPrice?: number } = {}) {
  const created = ListingDescription.create({
    title: 'A place',
    city: overrides.city ?? 'Lisbon',
    capacity: overrides.capacity ?? 2,
    nightlyPrice: overrides.nightlyPrice ?? 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  });
  if (created.isFailure()) throw new Error('the description is invalid');
  return created.data;
}

/** Saves a listing, published at `at` (or left as a draft), with its amenities and pets rule, and returns its id. */
async function save(
  host: Id,
  options: {
    at?: Date;
    draft?: boolean;
    city?: string;
    capacity?: number;
    nightlyPrice?: number;
    amenities?: AmenityName[];
    settings?: SettingName[];
    pets?: boolean;
    location?: { latitude: number; longitude: number; postalCode?: string };
    currency?: CurrencyCode;
  } = {},
): Promise<string> {
  const listing = Listing.create({
    hostId: host,
    description: description(options),
    currency: Currency.create(options.currency ?? 'EUR').data as Currency,
  });
  if (options.amenities) {
    const amenities = Amenities.create(options.amenities);
    if (amenities.isFailure()) throw new Error('the amenities are invalid');
    listing.declareAmenities({ id: host, managesOrganisation: false }, amenities.data);
  }
  if (options.settings) {
    const settings = Settings.create(options.settings, new SettingCatalogue(new Set(SETTINGS), new Map()));
    if (settings.isFailure()) throw new Error('the settings are invalid');
    listing.declareSettings({ id: host, managesOrganisation: false }, settings.data);
  }
  if (options.pets !== undefined) {
    const rules = HouseRules.create({
      pets: options.pets,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
    if (rules.isFailure()) throw new Error('the house rules are invalid');
    listing.declareHouseRules({ id: host, managesOrganisation: false }, rules.data);
  }
  if (options.location) {
    const place = Location.create(options.location);
    if (place.isFailure()) throw new Error('the location is invalid');
    listing.locate({ id: host, managesOrganisation: false }, place.data, null);
  }
  if (!options.draft)
    listing.publish(
      { id: host, managesOrganisation: false },
      CityRegistrationRule.unset(),
      options.at ?? new Date('2026-01-01T10:00:00Z'),
    );
  await listings.save(listing);
  return listing.toSnapshot().id;
}

describe('PostgresListingQueries.findPublished', () => {
  it('orders by the cheapest nightly price, then the first publication, then id', async () => {
    const host = Id.generate();
    const late = new Date('2027-01-05T10:00:00Z');
    const early = new Date('2027-01-01T10:00:00Z');
    const dear = await save(host, { nightlyPrice: 20000, at: early });
    const cheapLate = await save(host, { nightlyPrice: 9000, at: late });
    const cheapEarlyA = await save(host, { nightlyPrice: 9000, at: early });
    const cheapEarlyB = await save(host, { nightlyPrice: 9000, at: early });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS);

    const tie = [cheapEarlyA, cheapEarlyB].sort();
    expect(found.map(each => each.id)).toEqual([...tie, cheapLate, dear]);
  });

  it('finds only the published listings: no draft, suspended or archived one', async () => {
    const host = Id.generate();
    const published = await save(host, { at: new Date('2027-01-01T10:00:00Z') });
    await save(host, { draft: true });
    const suspended = Listing.create({ hostId: host, description: description() });
    suspended.publish(
      { id: host, managesOrganisation: false },
      CityRegistrationRule.unset(),
      new Date('2027-01-02T10:00:00Z'),
    );
    suspended.suspend({ id: host, managesOrganisation: false });
    await listings.save(suspended);
    const archived = Listing.create({ hostId: host, description: description() });
    archived.publish(
      { id: host, managesOrganisation: false },
      CityRegistrationRule.unset(),
      new Date('2027-01-03T10:00:00Z'),
    );
    archived.archive({ id: host, managesOrganisation: false });
    await listings.save(archived);

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS);

    expect(found.map(each => each.id)).toEqual([published]);
  });

  it('matches the city whatever its case, and no other city', async () => {
    const host = Id.generate();
    const lisbon = await save(host, { city: 'Lisbon' });
    await save(host, { city: 'Porto' });

    const found = await queries.findPublished({ city: 'LISBON', area: null }, 1, NO_FILTERS);

    expect(found.map(each => each.id)).toEqual([lisbon]);
  });

  it('keeps only the listings that take that many guests', async () => {
    const host = Id.generate();
    const small = await save(host, { capacity: 2 });
    const large = await save(host, { capacity: 4 });

    expect((await queries.findPublished({ city: 'Lisbon', area: null }, 3, NO_FILTERS)).map(each => each.id)).toEqual([
      large,
    ]);
    expect(
      (await queries.findPublished({ city: 'Lisbon', area: null }, 2, NO_FILTERS)).map(each => each.id).sort(),
    ).toEqual([small, large].sort());
  });

  it('keeps only the listings at or under the highest nightly price, and keeps their order', async () => {
    const host = Id.generate();
    const at = new Date('2027-01-01T10:00:00Z');
    const cheap = await save(host, { nightlyPrice: 8000, at });
    const exact = await save(host, { nightlyPrice: 12000, at });
    await save(host, { nightlyPrice: 12001, at });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, {
      ...NO_FILTERS,
      maxNightlyPrice: 12000,
    });

    expect(found.map(each => each.id)).toEqual([cheap, exact]);
  });

  it('keeps only the listings that have every amenity named, and no other', async () => {
    const host = Id.generate();
    const at = new Date('2027-01-01T10:00:00Z');
    const both = await save(host, { amenities: ['wifi', 'pool'], at });
    await save(host, { amenities: ['wifi'], at });
    const bothAndMore = await save(host, { amenities: ['kitchen', 'pool', 'wifi'], at });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, {
      ...NO_FILTERS,
      amenities: ['wifi', 'pool'],
    });

    // Same price and publication: the order is then the id's.
    expect(found.map(each => each.id)).toEqual([both, bothAndMore].sort());
  });

  it('keeps only the listings that have every setting named, and reads them in the order of the list (ADR 122)', async () => {
    const host = Id.generate();
    const at = new Date('2027-01-01T10:00:00Z');
    const both = await save(host, { settings: ['sea-view', 'seaside'], at });
    await save(host, { settings: ['seaside'], at });
    await save(host, { at });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, {
      ...NO_FILTERS,
      settings: ['seaside', 'sea-view'],
    });

    expect(found.map(each => each.id)).toEqual([both]);
    expect(found[0]?.settings).toEqual(['seaside', 'sea-view']);
  });

  it('keeps only the listings whose house rules allow pets, when asked', async () => {
    const host = Id.generate();
    const at = new Date('2027-01-01T10:00:00Z');
    const withPets = await save(host, { pets: true, at });
    await save(host, { pets: false, at });

    expect(
      (await queries.findPublished({ city: 'Lisbon', area: null }, 1, { ...NO_FILTERS, petsAllowed: true })).map(
        each => each.id,
      ),
    ).toEqual([withPets]);
    expect((await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS)).length).toBe(2);
  });

  it('applies the filters together, and keeps the order they leave', async () => {
    const host = Id.generate();
    const late = new Date('2027-01-05T10:00:00Z');
    const early = new Date('2027-01-01T10:00:00Z');
    const dearLater = await save(host, { nightlyPrice: 9000, amenities: ['pool'], pets: true, at: late });
    const dearEarlier = await save(host, { nightlyPrice: 9000, amenities: ['pool'], pets: true, at: early });
    await save(host, { nightlyPrice: 9000, amenities: ['pool'], pets: false, at: early });
    await save(host, { nightlyPrice: 15000, amenities: ['pool'], pets: true, at: early });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, {
      currency: null,
      maxNightlyPrice: 9000,
      amenities: ['pool'],
      settings: [],
      petsAllowed: true,
    });

    expect(found.map(each => each.id)).toEqual([dearEarlier, dearLater]);
  });
});

describe('PostgresListingQueries.findPublished in several currencies', () => {
  it('orders by currency code first, never comparing two currencies, and keeps the stated order within each', async () => {
    const host = Id.generate();
    const yen = await save(host, { nightlyPrice: 100, currency: 'JPY' });
    const dearEuro = await save(host, { nightlyPrice: 20000 });
    const franc = await save(host, { nightlyPrice: 50000, currency: 'CHF' });
    const cheapEuro = await save(host, { nightlyPrice: 9000 });

    const found = await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS);

    expect(found.map(each => [each.id, each.currency])).toEqual([
      [franc, 'CHF'],
      [cheapEuro, 'EUR'],
      [dearEuro, 'EUR'],
      [yen, 'JPY'],
    ]);
  });

  it('keeps one currency when asked, and a highest price only in the search currency, the euro by default', async () => {
    const host = Id.generate();
    const yen = await save(host, { nightlyPrice: 100, currency: 'JPY' });
    const euro = await save(host, { nightlyPrice: 9000 });

    const inYen = await queries.findPublished({ city: 'Lisbon', area: null }, 1, { ...NO_FILTERS, currency: 'JPY' });
    const cheap = await queries.findPublished({ city: 'Lisbon', area: null }, 1, {
      ...NO_FILTERS,
      maxNightlyPrice: 10000,
    });

    expect(inYen.map(each => each.id)).toEqual([yen]);
    expect(cheap.map(each => each.id)).toEqual([euro]);
  });
});

describe('PostgresListingQueries.findPublished by postal codes (a region)', () => {
  const BRITTANY = { country: 'FR', prefixes: ['22', '29', '35', '56'] };

  it("finds the listings of the country whose address's postal code starts with a prefix, and none placed without one", async () => {
    const host = Id.generate();
    const brest = await save(host, { location: { latitude: 48.39, longitude: -4.49, postalCode: '29200' } });
    const vannes = await save(host, { location: { latitude: 47.66, longitude: -2.76, postalCode: '56000' } });
    await save(host, { location: { latitude: 47.22, longitude: -1.55, postalCode: '44000' } });
    await save(host, { location: { latitude: 48.11, longitude: -1.68 } });
    await save(host, {});

    const found = await queries.findPublished({ city: null, area: null, postalCodes: BRITTANY }, 1, NO_FILTERS);

    expect(found.map(each => each.id).sort()).toEqual([brest, vannes].sort());
    expect(
      await queries.findPublished(
        { city: null, area: null, postalCodes: { country: 'FR', prefixes: [] } },
        1,
        NO_FILTERS,
      ),
    ).toEqual([]);
  });

  it('narrows by the city too, and answers the postal code to the host alone', async () => {
    const host = Id.generate();
    const point = { latitude: 48.39, longitude: -4.49 };
    const brest = await save(host, { city: 'Brest', location: { ...point, postalCode: '29200' } });
    await save(host, { city: 'Quimper', location: { latitude: 48, longitude: -4.1, postalCode: '29000' } });

    const found = await queries.findPublished({ city: 'brest', area: null, postalCodes: BRITTANY }, 1, NO_FILTERS);

    expect(found.map(each => each.id)).toEqual([brest]);
    expect((await queries.findView(brest, null, 'host'))?.location).toEqual({
      ...point,
      withinMetres: 0,
      postalCode: '29200',
    });
    expect((await queries.findView(brest, null, 'anyone'))?.location).not.toHaveProperty('postalCode');
  });
});

describe('PostgresListingQueries.findPublished by an area', () => {
  const BOX: ListingArea = { south: 38.7, west: -9.2, north: 38.8, east: -9.1 };

  it('finds the published listings placed inside the box, its edges included, and never one with no location', async () => {
    const host = Id.generate();
    const inside = await save(host, { location: { latitude: 38.75, longitude: -9.15 } });
    const onEdge = await save(host, { location: { latitude: 38.8, longitude: -9.2 } });
    await save(host, { location: { latitude: 39, longitude: -9.15 } });
    await save(host, {});

    const found = await queries.findPublished({ city: null, area: BOX }, 1, NO_FILTERS);

    expect(found.map(each => each.id).sort()).toEqual([inside, onEdge].sort());
  });

  it('narrows by the city too, when a city is given with the area', async () => {
    const host = Id.generate();
    const lisbon = await save(host, { city: 'Lisbon', location: { latitude: 38.75, longitude: -9.15 } });
    await save(host, { city: 'Sintra', location: { latitude: 38.75, longitude: -9.15 } });

    const found = await queries.findPublished({ city: 'lisbon', area: BOX }, 1, NO_FILTERS);

    expect(found.map(each => each.id)).toEqual([lisbon]);
  });

  it("answers the listing's place as anyone reads it, exactly to its host, and null for a listing not yet placed", async () => {
    const host = Id.generate();
    const point = { latitude: 38.75, longitude: -9.15 };
    const placed = await save(host, { location: point });
    const unplaced = await save(host, {});

    const moved = publicLocation(placed, point, false);
    expect(moved.withinMetres).toBe(100);
    expect((await queries.findView(placed))?.location).toEqual(moved);
    expect((await queries.findView(placed, null, 'anyone'))?.location).toEqual(moved);
    expect((await queries.findView(placed, null, 'host'))?.location).toEqual({
      ...point,
      withinMetres: 0,
      postalCode: null,
    });
    expect(
      (await queries.findByHostOrOrganisations(host.value, [])).find(each => each.id === placed)?.location,
    ).toEqual({ ...point, withinMetres: 0, postalCode: null });
    expect((await queries.findView(unplaced))?.location).toBeNull();
  });

  it('answers a search the moved point, and matches its area against the point its host set (ADR 115)', async () => {
    const host = Id.generate();
    const point = { latitude: 38.75, longitude: -9.15 };
    const placed = await save(host, { location: point });
    const tight = { south: 38.75, west: -9.15, north: 38.75, east: -9.15 };

    const found = await queries.findPublished({ city: null, area: tight }, 1, NO_FILTERS);
    expect(found.map(each => each.id)).toEqual([placed]);
    expect(found[0].location).toEqual(publicLocation(placed, point, false));
  });

  it('answers a unit of a room type exactly to anyone, and a unit detached from its type moved again (ADR 115)', async () => {
    const host = Id.generate();
    const point = { latitude: 41.15, longitude: -8.61 };
    const unitId = await save(host, { location: point });
    const unit = (await listings.findById(unitId)) as Listing;
    unit.unlist();
    await listings.save(unit);
    expect((await queries.findView(unitId))?.location).toEqual({ ...point, withinMetres: 0 });

    const detached = (await listings.findById(unitId)) as Listing;
    detached.relist();
    await listings.save(detached);
    expect((await queries.findView(unitId))?.location).toEqual(publicLocation(unitId, point, false));
  });
});

describe('PostgresListingQueries.findPublished and the units of a room type (ADR 109)', () => {
  it('never finds a listing kept out of the search on its own, and finds it again once it is searched again', async () => {
    const host = Id.generate();
    const home = await save(host, { at: new Date('2027-01-01T10:00:00Z') });
    const unitId = await save(host, { at: new Date('2027-01-02T10:00:00Z') });
    const unit = (await listings.findById(unitId)) as Listing;
    unit.unlist();
    await listings.save(unit);

    expect((await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS)).map(each => each.id)).toEqual([
      home,
    ]);
    // Read by its id, the unit is a listing like any other: published, bookable, with its own calendar.
    expect((await queries.findView(unitId))?.status).toBe('published');

    const again = (await listings.findById(unitId)) as Listing;
    expect(again.unlisted).toBe(true);
    again.relist();
    await listings.save(again);
    expect((await queries.findPublished({ city: 'Lisbon', area: null }, 1, NO_FILTERS)).map(each => each.id)).toEqual([
      home,
      unitId,
    ]);
  });
});
