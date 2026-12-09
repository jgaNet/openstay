import { ExecutionContext } from '@Architecture/Application';

import { IUnitListings, UnitListing } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import {
  IEstablishmentQueries,
  RoomTypePlace,
} from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { RoomTypeView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';
import { NightState } from '@Contexts/Hotels/Domain/Nights';

import { SearchRoomTypesQueryHandler } from './SearchRoomTypesQueryHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const context = { auth: {} } as unknown as ExecutionContext;
const type = (id: string, unitIds: string[]): RoomTypeView => ({
  id,
  establishmentId: 'est-1',
  establishmentName: 'Hotel Azul',
  organisationId: 'org-1',
  establishmentStatus: 'published',
  city: 'Porto',
  country: 'PT',
  location: { latitude: 41.14, longitude: -8.61 },
  name: `Type ${id}`,
  description: '',
  capacity: 2,
  nightlyPrice: 9000,
  currency: 'EUR',
  unitIds,
  language: 'en',
  translations: [{ language: 'fr', name: `Type ${id} (fr)`, description: 'en français' }],
});
const unit = (id: string, status = 'published', coverPhotoUrl: string | null = null): UnitListing => ({
  id,
  organisationId: 'org-1',
  status,
  coverPhotoUrl,
  hostId: 'host-1',
});

function handler(types: RoomTypeView[], units: UnitListing[], states: Record<string, NightState[]>) {
  const asked: { place?: RoomTypePlace; guests?: number; at?: Date } = {};
  const queries = {
    findPublishedRoomTypes: async (place: RoomTypePlace, guests: number) => {
      Object.assign(asked, { place, guests });
      return types;
    },
  } as unknown as IEstablishmentQueries;
  const listings: IUnitListings = {
    find: async () => null,
    findMany: async ids => units.filter(each => ids.includes(each.id)),
    countries: async () => ['PT'],
  };
  const nights: IUnitNights = {
    statesOf: async (unitIds, list, at) => {
      asked.at = at;
      return new Map(unitIds.map(id => [id, states[id] ?? list.map(() => 'free' as const)]));
    },
  };
  return { instance: new SearchRoomTypesQueryHandler(queries, listings, nights, () => NOW), asked };
}

describe('SearchRoomTypesQueryHandler (the hotels storm)', () => {
  it('answers the types with a published unit free on every night, with their free units and the first cover', async () => {
    const { instance, asked } = handler(
      [type('a', ['a1', 'a2', 'a3']), type('b', ['b1']), type('c', ['c1'])],
      [
        unit('a1'),
        unit('a2', 'published', 'https://photos/a2.jpg'),
        unit('a3', 'draft'),
        unit('b1'),
        unit('c1', 'draft'),
      ],
      { b1: ['free', 'booked'] },
    );
    const result = await instance.handle({ city: ' Porto ', from: '2027-03-01', to: '2027-03-03', guests: 2 }, context);
    expect(asked).toEqual({ place: { city: 'Porto', area: null }, guests: 2, at: NOW });
    expect(result.data).toEqual([
      {
        id: 'a',
        establishmentId: 'est-1',
        establishmentName: 'Hotel Azul',
        city: 'Porto',
        country: 'PT',
        location: { latitude: 41.14, longitude: -8.61 },
        name: 'Type a',
        description: '',
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        freeUnits: 2,
        coverPhotoUrl: 'https://photos/a2.jpg',
        language: 'en',
      },
    ]);
    // In the reader's language when the type has it (ADR 126).
    const french = await instance.handle(
      { city: 'Porto', from: '2027-03-01', to: '2027-03-03', guests: 2, acceptLanguage: 'fr-FR,fr;q=0.9' },
      context,
    );
    expect(french.data?.[0]).toMatchObject({ language: 'fr', name: 'Type a (fr)', description: 'en français' });
  });

  it('asks for the types of an area, as text or numbers, beside or instead of a city (the establishment-location storm)', async () => {
    const { instance, asked } = handler([], [], {});
    const nights = { from: '2027-03-01', to: '2027-03-03' };
    const area = { south: '41.1', west: '-8.7', north: '41.2', east: '-8.5' };
    expect((await instance.handle({ ...area, ...nights }, context)).isSuccess()).toBe(true);
    expect(asked.place).toEqual({ city: null, area: { south: 41.1, west: -8.7, north: 41.2, east: -8.5 } });
    await instance.handle({ city: 'Porto', south: 41.1, west: -8.7, north: 41.2, east: -8.5, ...nights }, context);
    expect(asked.place).toEqual({ city: 'Porto', area: { south: 41.1, west: -8.7, north: 41.2, east: -8.5 } });
  });

  it('refuses a search that makes no sense by name', async () => {
    const { instance } = handler([], [], {});
    const typeOf = async (query: Record<string, unknown>) => (await instance.handle(query, context)).error?.type;
    const nights = { from: '2027-03-01', to: '2027-03-03' };
    const area = { south: '41.1', west: '-8.7', north: '41.2', east: '-8.5' };
    expect(await typeOf(nights)).toBe('InvalidRoomTypeSearch');
    expect(await typeOf({ city: '  ', ...area, ...nights })).toBe('InvalidRoomTypeSearch');
    expect(await typeOf({ city: 'Porto', from: '2027-03-03', to: '2027-03-01' })).toBe('InvalidNights');
    expect(await typeOf({ south: '41.1', north: '41.2', ...nights })).toBe('AreaEdgesPartial');
    expect(await typeOf({ ...area, south: '-91', ...nights })).toBe('InvalidCoordinate');
    expect(await typeOf({ ...area, east: 'east', ...nights })).toBe('InvalidCoordinate');
    expect(await typeOf({ ...area, east: '180.5', ...nights })).toBe('InvalidCoordinate');
    expect(await typeOf({ ...area, south: '41.3', ...nights })).toBe('SouthAboveNorth');
    expect(await typeOf({ ...area, west: '-8.4', ...nights })).toBe('WestEastOfEast');
  });
});
