import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { NightState } from '@Contexts/Hotels/Domain/Nights';

import { BlockUnitsCommandEvent } from './BlockUnitsCommandEvent';
import { BlockUnitsCommandHandler } from './BlockUnitsCommandHandler';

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

/** The calendars say each unit's nights are `states`, by unit; a unit not named has every night free. */
const nights = (states: Record<string, NightState[]>, asked: { nights?: string[]; at?: Date } = {}): IUnitNights => ({
  statesOf: async (unitIds, list, at) => {
    asked.nights = list;
    asked.at = at;
    return new Map(unitIds.map(unitId => [unitId, states[unitId] ?? list.map(() => 'free' as const)]));
  },
});

describe('BlockUnitsCommandHandler (the hotels storm)', () => {
  it('blocks the first units free on every night, read from their calendars at the clock’s now', async () => {
    const h = await hotel('owner', 3);
    const asked: { nights?: string[]; at?: Date } = {};
    const instance = new BlockUnitsCommandHandler(
      h.roomTypes,
      nights({ [h.unitIds[0]]: ['booked', 'free'] }, asked),
      h.actors,
      () => NOW,
    );
    const block = BlockUnitsCommandEvent.set({
      establishmentId: h.establishmentId,
      roomTypeId: h.roomTypeId,
      count: 2,
      from: '2027-03-01',
      to: '2027-03-03',
    });
    expect((await instance.execute(block, context('o'))).data).toEqual({
      unitIds: h.unitIds.slice(1),
      from: '2027-03-01',
      to: '2027-03-03',
    });
    expect(asked).toEqual({ nights: ['2027-03-01', '2027-03-02'], at: NOW });
  });

  it('refuses fewer free units than asked, nights that make no sense, and a count out of range', async () => {
    const h = await hotel('owner', 2);
    const instance = new BlockUnitsCommandHandler(
      h.roomTypes,
      nights({ [h.unitIds[1]]: ['blocked'] }),
      h.actors,
      () => NOW,
    );
    const block = (count: number, from = '2027-03-01', to = '2027-03-02') =>
      instance.execute(
        BlockUnitsCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, count, from, to }),
        context('o'),
      );
    expect(typeOf((await block(2)).error)).toBe('NotEnoughFreeUnits');
    expect(typeOf((await block(1, '2027-03-02', '2027-03-01')).error)).toBe('InvalidNights');
    expect(typeOf((await block(0)).error)).toBe('InvalidUnitCount');
    expect(h.roomTypes.kept.get(h.roomTypeId)?.version).toBe(1);
  });
});
