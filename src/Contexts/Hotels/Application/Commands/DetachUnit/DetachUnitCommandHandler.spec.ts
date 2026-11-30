import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { DetachUnitCommandEvent } from './DetachUnitCommandEvent';
import { DetachUnitCommandHandler } from './DetachUnitCommandHandler';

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

describe('DetachUnitCommandHandler (the hotels storm)', () => {
  it('detaches one of the type’s units, and refuses a listing that is none of them and a viewer', async () => {
    const h = await hotel('owner', 2);
    const instance = new DetachUnitCommandHandler(h.roomTypes, h.actors, () => NOW);
    const detach = (unitId: string, handler = instance) =>
      handler.execute(
        DetachUnitCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, unitId }),
        context('o'),
      );
    expect((await detach(h.unitIds[0])).data).toEqual({ unitId: h.unitIds[0] });
    expect(h.roomTypes.kept.get(h.roomTypeId)?.unitIds).toEqual([h.unitIds[1]]);
    expect(typeOf((await detach(h.unitIds[0])).error)).toBe('NotAUnitOfTheType');
    const viewer = new DetachUnitCommandHandler(
      h.roomTypes,
      { ...h.actors, permissionIn: async () => 'viewer' },
      () => NOW,
    );
    expect(typeOf((await detach(h.unitIds[1], viewer)).error)).toBe('NotAnEstablishmentManager');
  });
});
