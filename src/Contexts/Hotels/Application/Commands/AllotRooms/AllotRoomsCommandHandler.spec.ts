import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { NightState } from '@Contexts/Hotels/Domain/Nights';
import { InMemoryAllotments } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { AllotRoomsCommandEvent } from './AllotRoomsCommandEvent';
import { AllotRoomsCommandHandler } from './AllotRoomsCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;
const owner = { id: new Id('owner-1'), permission: 'owner' as const };

/** A published establishment of org-1 and one room type of it with `units` units, stored; the actors answer `permission`. */
async function hotel(permission: Permission | null, units = 0) {
  const establishments = new InMemoryEstablishments();
  const roomTypes = new InMemoryRoomTypes();
  const establishment = Establishment.open({
    organisation: { id: 'org-1', ownerId: 'owner-1', traderDeclared: true },
    by: owner,
    details: { name: 'Hotel Azul', description: '', address: 'Rua 1', receptionHours: null },
    place: { city: 'Porto', country: 'PT', currency: 'EUR' },
    countries: ['PT'],
    at: NOW,
  }).data as Establishment;
  establishment.publish(owner, NOW);
  await establishments.save(establishment);
  const roomType = RoomType.addType({
    establishment: {
      id: establishment._id.value,
      organisationId: 'org-1',
      hostId: 'owner-1',
      city: 'Porto',
      country: 'PT',
      currency: 'EUR',
    },
    by: owner,
    details: { name: 'Double', description: '', capacity: 2 },
    nightlyPrice: 9000,
    at: NOW,
  }).data as RoomType;
  if (units) roomType.addUnits(owner, units, null, NOW);
  await roomTypes.save(roomType);
  const actors: IEstablishmentActors = {
    organisation: async () => null,
    permissionIn: async () => permission,
    organisationIdsOf: async () => [],
  };
  return {
    establishments,
    roomTypes,
    actors,
    establishmentId: establishment._id.value,
    roomTypeId: roomType._id.value,
    unitIds: roomType.unitIds,
  };
}

const published = (drafts: string[] = []): IUnitListings => ({
  find: async () => null,
  findMany: async ids =>
    ids.map(id => ({
      id,
      organisationId: 'org-1',
      status: drafts.includes(id) ? 'draft' : 'published',
      coverPhotoUrl: null,
      hostId: 'host-1',
    })),
  countries: async () => ['PT'],
});
const nights = (states: Record<string, NightState[]> = {}): IUnitNights => ({
  statesOf: async (unitIds, list) =>
    new Map(unitIds.map(unitId => [unitId, states[unitId] ?? list.map(() => 'free' as const)])),
});

describe('AllotRoomsCommandHandler (the hotels storm)', () => {
  it('names the first published units free on every night for a signed-in traveller, and keeps the allotment', async () => {
    const h = await hotel(null, 3);
    const allotments = new InMemoryAllotments();
    const instance = new AllotRoomsCommandHandler(
      allotments,
      h.roomTypes,
      h.establishments,
      published([h.unitIds[0]]),
      nights(),
      () => NOW,
    );
    const result = await instance.execute(
      AllotRoomsCommandEvent.set({
        roomTypeId: h.roomTypeId,
        rooms: 2,
        from: '2027-03-01',
        to: '2027-03-03',
        guests: 4,
      }),
      context('traveller-1'),
    );
    const { id, unitIds } = result.data as { id: string; unitIds: string[] };
    expect(unitIds).toEqual(h.unitIds.slice(1));
    expect(allotments.kept.get(id)).toMatchObject({
      accountId: 'traveller-1',
      unitIds,
      guests: 4,
      roomTypeId: h.roomTypeId,
    });
  });

  it('refuses a caller nobody signed in, a type that is not there, and fewer free units than rooms', async () => {
    const h = await hotel(null, 2);
    const instance = new AllotRoomsCommandHandler(
      new InMemoryAllotments(),
      h.roomTypes,
      h.establishments,
      published(),
      nights({ [h.unitIds[0]]: ['free', 'booked'] }),
      () => NOW,
    );
    const allot = (roomTypeId: string, rooms: number, id?: string) =>
      instance.execute(
        AllotRoomsCommandEvent.set({ roomTypeId, rooms, from: '2027-03-01', to: '2027-03-03', guests: rooms }),
        context(id),
      );
    expect(typeOf((await allot(h.roomTypeId, 1)).error)).toBe('NotAllowed');
    expect(typeOf((await allot('nope', 1, 't')).error)).toBe('NotFound');
    expect(typeOf((await allot(h.roomTypeId, 2, 't')).error)).toBe('NotEnoughFreeUnits');
    expect((await allot(h.roomTypeId, 1, 't')).data).toMatchObject({ unitIds: [h.unitIds[1]] });
  });
});
