import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { RoomTypeDescribedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { DescribeRoomTypeCommandEvent } from './DescribeRoomTypeCommandEvent';
import { DescribeRoomTypeCommandHandler } from './DescribeRoomTypeCommandHandler';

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

describe('DescribeRoomTypeCommandHandler (the hotels storm)', () => {
  it('describes the type for its owner, and refuses a type of another establishment and a capacity out of range', async () => {
    const h = await hotel('owner');
    const instance = new DescribeRoomTypeCommandHandler(h.roomTypes, h.actors, () => NOW);
    const describe = (establishmentId: string, capacity = 3) =>
      instance.execute(
        DescribeRoomTypeCommandEvent.set({
          establishmentId,
          roomTypeId: h.roomTypeId,
          name: 'Triple',
          description: 'Three',
          capacity,
        }),
        context('owner-1'),
      );
    expect((await describe(h.establishmentId)).data).toEqual({ id: h.roomTypeId });
    expect(h.roomTypes.kept.get(h.roomTypeId)).toMatchObject({ name: 'Triple', capacity: 3, version: 2 });
    expect(typeOf((await describe('other-establishment')).error)).toBe('NotFound');
    expect(typeOf((await describe(h.establishmentId, 17)).error)).toBe('InvalidRoomTypeCapacity');
  });

  it('records the type described with its units as they are now, for Listings to describe each (the room-type-description storm)', async () => {
    const h = await hotel('manager', 2);
    const published: unknown[] = [];
    const ctx = {
      ...context('manager-1'),
      afterCommit: (callback: () => void) => callback(),
      eventBus: { publish: (event: unknown) => published.push(event) },
    } as unknown as ExecutionContext;
    const result = await new DescribeRoomTypeCommandHandler(h.roomTypes, h.actors, () => NOW).execute(
      DescribeRoomTypeCommandEvent.set({
        establishmentId: h.establishmentId,
        roomTypeId: h.roomTypeId,
        name: 'Twin',
        description: 'Two beds',
        capacity: 2,
      }),
      ctx,
    );
    expect(result.isSuccess()).toBe(true);
    expect(published).toEqual([
      RoomTypeDescribedEvent.set({
        roomTypeId: h.roomTypeId,
        establishmentId: h.establishmentId,
        unitIds: h.unitIds,
        name: 'Twin',
        description: 'Two beds',
        capacity: 2,
        by: 'manager-1',
        at: NOW.toISOString(),
      }),
    ]);
  });
});
