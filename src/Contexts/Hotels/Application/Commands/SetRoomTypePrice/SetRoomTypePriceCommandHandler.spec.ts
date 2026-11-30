import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { RoomTypePriceSetEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

import { SetRoomTypePriceCommandEvent } from './SetRoomTypePriceCommandEvent';
import { SetRoomTypePriceCommandHandler } from './SetRoomTypePriceCommandHandler';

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

describe('SetRoomTypePriceCommandHandler (the hotels storm)', () => {
  it('sets the type’s price for a manager, and publishes the fact naming the units it prices', async () => {
    const h = await hotel('manager', 2);
    const published: unknown[] = [];
    const ctx = {
      auth: { subjectId: 'manager-1', role: Role.USER },
      afterCommit: (callback: () => void) => callback(),
      eventBus: { publish: (event: unknown) => published.push(event) },
    } as unknown as ExecutionContext;
    const instance = new SetRoomTypePriceCommandHandler(h.roomTypes, h.actors, () => NOW);
    const set = SetRoomTypePriceCommandEvent.set({
      establishmentId: h.establishmentId,
      roomTypeId: h.roomTypeId,
      nightlyPrice: 11000,
    });
    expect((await instance.execute(set, ctx)).data).toEqual({ id: h.roomTypeId });
    expect(h.roomTypes.kept.get(h.roomTypeId)?.nightlyPrice).toBe(11000);
    expect(published).toEqual([
      RoomTypePriceSetEvent.set({
        roomTypeId: h.roomTypeId,
        unitIds: h.unitIds,
        nightlyPrice: 11000,
        currency: 'EUR',
        at: NOW.toISOString(),
      }),
    ]);
  });

  it('refuses a viewer and a price below the floor', async () => {
    const h = await hotel('viewer', 1);
    const instance = new SetRoomTypePriceCommandHandler(h.roomTypes, h.actors, () => NOW);
    const set = (nightlyPrice: number) =>
      instance.execute(
        SetRoomTypePriceCommandEvent.set({
          establishmentId: h.establishmentId,
          roomTypeId: h.roomTypeId,
          nightlyPrice,
        }),
        context('v'),
      );
    expect(typeOf((await set(11000)).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf((await set(99)).error)).toBe('InvalidRoomTypePrice');
    expect(h.roomTypes.kept.get(h.roomTypeId)?.nightlyPrice).toBe(9000);
  });
});
