import { Id } from '@Architecture/Domain';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Allotment } from '@Contexts/Hotels/Domain/Allotment/Allotment';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { EstablishmentLocation } from '@Contexts/Hotels/Domain/Establishment/EstablishmentLocation';
import { Nights } from '@Contexts/Hotels/Domain/Nights';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

import { PostgresAllotmentQueries } from './PostgresAllotmentQueries';
import { PostgresAllotments } from './PostgresAllotments';
import { PostgresEstablishmentQueries } from './PostgresEstablishmentQueries';
import { PostgresEstablishments } from './PostgresEstablishments';
import { PostgresRoomTypes } from './PostgresRoomTypes';

/**
 * The Hotels adapters over PostgreSQL: each aggregate saved at the version it was read at (CONC-OPTIMISTIC), a listing a unit of one
 * type at most, and the search's order and filters as the queries port states them.
 */
const AT = new Date('2026-11-30T10:00:00.000Z');
const owner = { id: new Id('owner-1'), permission: 'owner' as const };
let database: PostgresDatabase;
let establishments: PostgresEstablishments;
let roomTypes: PostgresRoomTypes;
let allotments: PostgresAllotments;
let queries: PostgresEstablishmentQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  establishments = new PostgresEstablishments(database);
  roomTypes = new PostgresRoomTypes(database);
  allotments = new PostgresAllotments(database);
  queries = new PostgresEstablishmentQueries(database);
  await database.migrate();
});
afterEach(() => database.close());

async function establishment(city = 'Porto', publish = true, organisationId = 'org-1'): Promise<Establishment> {
  const opened = Establishment.open({
    organisation: { id: organisationId, ownerId: 'owner-1', traderDeclared: true },
    by: owner,
    details: {
      name: `Hotel ${city}`,
      description: '',
      address: 'Rua 1',
      receptionHours: { from: '07:00', to: '22:00' },
    },
    place: { city, country: 'PT', currency: 'EUR' },
    countries: ['PT'],
    at: AT,
  }).data as Establishment;
  if (publish) opened.publish(owner, AT);
  expect((await establishments.save(opened)).isSuccess()).toBe(true);
  return opened;
}

async function roomType(of: Establishment, { capacity = 2, nightlyPrice = 9000, units = 0 } = {}): Promise<RoomType> {
  const added = RoomType.addType({
    establishment: { id: of._id.value, organisationId: of.organisationId, hostId: of.hostId, ...of.place },
    by: owner,
    details: { name: `Type ${nightlyPrice}`, description: '', capacity },
    nightlyPrice,
    at: AT,
  }).data as RoomType;
  if (units) added.addUnits(owner, units, null, AT);
  expect((await roomTypes.save(added)).isSuccess()).toBe(true);
  return added;
}

describe('the Hotels PostgreSQL adapters', () => {
  it('save an establishment at the version it was read at, and refuse a stale one with a ConcurrencyConflict', async () => {
    const saved = await establishment();
    const first = (await establishments.findById(saved._id.value)) as Establishment;
    const second = (await establishments.findById(saved._id.value)) as Establishment;
    expect(first.toSnapshot()).toEqual({ ...saved.toSnapshot(), version: 1 });

    first.describe(owner, { name: 'First', description: '', address: 'Rua 1', receptionHours: null }, AT);
    second.describe(owner, { name: 'Second', description: '', address: 'Rua 1', receptionHours: null }, AT);
    expect((await establishments.save(first)).isSuccess()).toBe(true);
    expect((await establishments.save(second)).error?.type).toBe('ConcurrencyConflict');
    expect((await establishments.findById(saved._id.value))?.toSnapshot()).toMatchObject({
      name: 'First',
      version: 2,
      receptionHours: null,
    });
  });

  it('keep a room type’s units in their order, find the type of a unit, and refuse a stale type', async () => {
    const hotel = await establishment();
    const saved = await roomType(hotel, { units: 3 });
    const read = (await roomTypes.findById(saved._id.value)) as RoomType;
    expect(read.unitIds).toEqual(saved.unitIds);
    expect((await roomTypes.findByUnit(saved.unitIds[1]))?._id.value).toBe(saved._id.value);
    expect(await roomTypes.findByUnit('no-such-listing')).toBeNull();

    const stale = (await roomTypes.findById(saved._id.value)) as RoomType;
    read.detachUnit(owner, saved.unitIds[0], AT);
    expect((await roomTypes.save(read)).isSuccess()).toBe(true);
    stale.addUnits(owner, 1, null, AT);
    expect((await roomTypes.save(stale)).error?.type).toBe('ConcurrencyConflict');
    expect((await roomTypes.findById(saved._id.value))?.unitIds).toEqual(saved.unitIds.slice(1));
  });

  it('never keep a listing as a unit of two types: the table refuses it whatever the code checked', async () => {
    const hotel = await establishment();
    const first = await roomType(hotel, { units: 1 });
    const second = await roomType(hotel);
    second.attachUnit(owner, { id: first.unitIds[0], organisationId: 'org-1', archived: false }, false, null, AT);
    await expect(roomTypes.save(second)).rejects.toThrow();
  });

  it('answer the published types of a city, whatever its case, that take the guests, by currency, price and id', async () => {
    const porto = await establishment('Porto');
    const draft = await establishment('Porto', false);
    const lisbon = await establishment('Lisboa');
    const dear = await roomType(porto, { nightlyPrice: 12000, units: 1 });
    const cheap = await roomType(porto, { nightlyPrice: 8000, units: 2 });
    await roomType(porto, { nightlyPrice: 7000, capacity: 1 });
    await roomType(draft, { nightlyPrice: 5000 });
    await roomType(lisbon, { nightlyPrice: 5000 });

    const found = await queries.findPublishedRoomTypes({ city: 'PORTO', area: null }, 2);
    expect(found.map(each => each.id)).toEqual([cheap._id.value, dear._id.value]);
    expect(found[0]).toEqual({
      id: cheap._id.value,
      establishmentId: porto._id.value,
      establishmentName: 'Hotel Porto',
      organisationId: 'org-1',
      establishmentStatus: 'published',
      city: 'Porto',
      country: 'PT',
      location: null,
      name: 'Type 8000',
      description: '',
      capacity: 2,
      nightlyPrice: 8000,
      currency: 'EUR',
      unitIds: cheap.unitIds,
      language: null,
      translations: [],
    });
    expect(await queries.findRoomType(lisbon._id.value, cheap._id.value)).toBeNull();
  });

  it('keep an establishment’s place, answer it with the establishment and its types, and search an area, edges inclusive', async () => {
    const place = (latitude: number, longitude: number) =>
      EstablishmentLocation.create({ latitude, longitude }).data as EstablishmentLocation;
    const inside = await establishment('Porto');
    const onEdge = await establishment('Gaia');
    const outside = await establishment('Braga');
    const unplaced = await establishment('Porto');
    const types = new Map<Establishment, RoomType>();
    for (const each of [inside, onEdge, outside, unplaced]) types.set(each, await roomType(each, { units: 1 }));
    for (const [each, latitude, longitude] of [
      [inside, 41.15, -8.61],
      [onEdge, 41.1, -8.7],
      [outside, 41.55, -8.42],
    ] as const) {
      const read = (await establishments.findById(each._id.value)) as Establishment;
      read.locate(owner, place(latitude, longitude), await roomTypes.unitIdsOfEstablishment(each._id.value), AT);
      expect((await establishments.save(read)).isSuccess()).toBe(true);
    }

    expect((await establishments.findById(inside._id.value))?.location).toEqual({ latitude: 41.15, longitude: -8.61 });
    expect((await queries.findView(inside._id.value))?.location).toEqual({ latitude: 41.15, longitude: -8.61 });
    expect((await queries.findView(unplaced._id.value))?.location).toBeNull();
    expect((await queries.findRoomTypeById(types.get(onEdge)!._id.value))?.location).toEqual({
      latitude: 41.1,
      longitude: -8.7,
    });
    expect(await roomTypes.unitIdsOfEstablishment(inside._id.value)).toEqual(types.get(inside)!.unitIds);

    const area = { south: 41.1, west: -8.7, north: 41.2, east: -8.5 };
    const ids = async (city: string | null) =>
      (await queries.findPublishedRoomTypes({ city, area }, 1)).map(each => each.establishmentId).sort();
    expect(await ids(null)).toEqual([inside._id.value, onEdge._id.value].sort());
    expect(await ids('porto')).toEqual([inside._id.value]);
  });

  it('answer an establishment with its types and their units counted, and the establishments of organisations, newest first', async () => {
    const first = await establishment('Porto', true, 'org-1');
    const second = await establishment('Braga', false, 'org-2');
    await establishment('Faro', true, 'org-3');
    const type = await roomType(first, { units: 2 });

    expect((await queries.findView(first._id.value))?.roomTypes).toEqual([
      {
        id: type._id.value,
        name: 'Type 9000',
        description: '',
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        units: 2,
        language: null,
        translations: [],
      },
    ]);
    expect((await queries.findView(first._id.value))?.receptionHours).toEqual({ from: '07:00', to: '22:00' });
    expect((await queries.findByOrganisations(['org-1', 'org-2'])).map(each => each.id)).toEqual([
      second._id.value,
      first._id.value,
    ]);
    expect(await queries.findByOrganisations([])).toEqual([]);

    // The texts in other languages are kept with the establishment and its types, and read back as they were written (ADR 126).
    const owner = { id: new Id('owner-1'), permission: 'owner' as const };
    const stored = (await establishments.findById(first._id.value)) as Establishment;
    stored.translate(owner, { language: 'en', description: 'By the river' }, AT);
    expect((await establishments.save(stored)).isSuccess()).toBe(true);
    const kept = (await roomTypes.findById(type._id.value)) as RoomType;
    kept.translateType(owner, { language: 'fr', name: 'Double', description: 'Vue' }, AT);
    expect((await roomTypes.save(kept)).isSuccess()).toBe(true);
    const read = await queries.findView(first._id.value);
    expect(read?.translations).toEqual([{ language: 'en', description: 'By the river' }]);
    expect(read?.roomTypes[0].translations).toEqual([{ language: 'fr', name: 'Double', description: 'Vue' }]);
    expect((await roomTypes.findById(type._id.value))?.translations).toEqual(kept.translations);

    // Written without a language, their own text written in a language gives them one, kept on the next read.
    const unnamed = (await establishments.findById(first._id.value)) as Establishment;
    unnamed.translate(owner, { language: 'pt', description: unnamed.toSnapshot().description }, AT);
    expect((await establishments.save(unnamed)).isSuccess()).toBe(true);
    const own = (await roomTypes.findById(type._id.value)) as RoomType;
    const { name, description } = own.toSnapshot();
    own.translateType(owner, { language: 'pt', name, description }, AT);
    expect((await roomTypes.save(own)).isSuccess()).toBe(true);
    expect((await establishments.findById(first._id.value))?.language).toBe('pt');
    expect((await roomTypes.findById(type._id.value))?.language).toBe('pt');
  });

  it('keep an allotment and answer it as its traveller reads it', async () => {
    const allotted = Allotment.allot({
      roomType: { id: 'type-1', establishmentId: 'est-1', capacity: 2 },
      by: new Id('traveller-1'),
      rooms: 2,
      guests: 3,
      nights: Nights.create({ from: '2027-03-01', to: '2027-03-03' }).data as Nights,
      free: ['u1', 'u2', 'u3'],
      today: '2026-11-30',
      at: AT,
    }).data as Allotment;
    expect((await allotments.save(allotted)).isSuccess()).toBe(true);
    expect((await allotments.findById(allotted._id.value))?.toSnapshot()).toEqual({
      ...allotted.toSnapshot(),
      version: 1,
    });
    expect(await new PostgresAllotmentQueries(database).findView(allotted._id.value)).toEqual({
      id: allotted._id.value,
      roomTypeId: 'type-1',
      establishmentId: 'est-1',
      accountId: 'traveller-1',
      unitIds: ['u1', 'u2'],
      from: '2027-03-01',
      to: '2027-03-03',
      guests: 3,
      allottedAt: AT.toISOString(),
    });
  });
});
