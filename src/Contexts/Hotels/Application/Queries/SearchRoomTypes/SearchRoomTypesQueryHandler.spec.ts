import { ExecutionContext } from '@Architecture/Application';

import { IUnitListings, UnitListing } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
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
  name: `Type ${id}`,
  description: '',
  capacity: 2,
  nightlyPrice: 9000,
  currency: 'EUR',
  unitIds,
});
const unit = (id: string, status = 'published', coverPhotoUrl: string | null = null): UnitListing => ({
  id,
  organisationId: 'org-1',
  status,
  coverPhotoUrl,
});

function handler(types: RoomTypeView[], units: UnitListing[], states: Record<string, NightState[]>) {
  const asked: { city?: string; guests?: number; at?: Date } = {};
  const queries = {
    findPublishedRoomTypes: async (city: string, guests: number) => {
      Object.assign(asked, { city, guests });
      return types;
    },
  } as unknown as IEstablishmentQueries;
  const listings: IUnitListings = {
    find: async () => null,
    findMany: async ids => units.filter(each => ids.includes(each.id)),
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
    expect(asked).toEqual({ city: 'Porto', guests: 2, at: NOW });
    expect(result.data).toEqual([
      {
        id: 'a',
        establishmentId: 'est-1',
        establishmentName: 'Hotel Azul',
        city: 'Porto',
        country: 'PT',
        name: 'Type a',
        description: '',
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        freeUnits: 2,
        coverPhotoUrl: 'https://photos/a2.jpg',
      },
    ]);
  });

  it('refuses a search that makes no sense by name', async () => {
    const { instance } = handler([], [], {});
    const typeOf = async (query: Record<string, unknown>) => (await instance.handle(query, context)).error?.type;
    expect(await typeOf({ from: '2027-03-01', to: '2027-03-03' })).toBe('InvalidRoomTypeSearch');
    expect(await typeOf({ city: 'Porto', from: '2027-03-03', to: '2027-03-01' })).toBe('InvalidNights');
  });
});
