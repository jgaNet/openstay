import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { EstablishmentLocation } from '@Contexts/Hotels/Domain/Establishment/EstablishmentLocation';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { AddUnitsCommandEvent } from './AddUnitsCommandEvent';
import { AddUnitsCommandHandler } from './AddUnitsCommandHandler';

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

describe('AddUnitsCommandHandler (the hotels storm)', () => {
  it('adds the units after the ones the type has, and answers their new ids', async () => {
    const h = await hotel('owner', 1);
    const instance = new AddUnitsCommandHandler(h.roomTypes, h.establishments, h.actors, () => NOW);
    const result = await instance.execute(
      AddUnitsCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, count: 2 }),
      context('owner-1'),
    );
    const { unitIds } = result.data as { unitIds: string[] };
    expect(unitIds).toHaveLength(2);
    expect(h.roomTypes.kept.get(h.roomTypeId)?.unitIds).toEqual([...h.unitIds, ...unitIds]);
  });

  it('announces the units at the establishment’s point once it is placed, and at none before (the establishment-location storm)', async () => {
    const h = await hotel('owner');
    const published: { name: string; payload: Record<string, unknown> }[] = [];
    const recording = {
      auth: { subjectId: 'owner-1', role: Role.USER },
      afterCommit: (callback: () => void) => callback(),
      eventBus: { publish: (event: { name: string; payload: Record<string, unknown> }) => published.push(event) },
    } as unknown as ExecutionContext;
    const instance = new AddUnitsCommandHandler(h.roomTypes, h.establishments, h.actors, () => NOW);
    const add = () =>
      instance.execute(
        AddUnitsCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, count: 1 }),
        recording,
      );
    await add();
    const establishment = (await h.establishments.findById(h.establishmentId))!;
    const point = EstablishmentLocation.create({ latitude: 41.14, longitude: -8.61 }).data as EstablishmentLocation;
    establishment.locate(owner, point, [], NOW);
    await h.establishments.save(establishment);
    await add();
    expect(published.map(each => each.payload.location)).toEqual([null, { latitude: 41.14, longitude: -8.61 }]);
  });

  it('refuses a count out of 1 to 50, a viewer and a caller nobody signed in', async () => {
    const owners = await hotel('owner');
    const add = (instance: AddUnitsCommandHandler, count: number, id?: string) =>
      instance.execute(
        AddUnitsCommandEvent.set({ establishmentId: owners.establishmentId, roomTypeId: owners.roomTypeId, count }),
        context(id),
      );
    const asOwner = new AddUnitsCommandHandler(owners.roomTypes, owners.establishments, owners.actors, () => NOW);
    expect(typeOf((await add(asOwner, 0, 'o')).error)).toBe('InvalidUnitCount');
    expect(typeOf((await add(asOwner, 2)).error)).toBe('NotAllowed');
    const viewers = await hotel('viewer');
    const asViewer = new AddUnitsCommandHandler(viewers.roomTypes, viewers.establishments, viewers.actors, () => NOW);
    expect(
      typeOf(
        (
          await asViewer.execute(
            AddUnitsCommandEvent.set({
              establishmentId: viewers.establishmentId,
              roomTypeId: viewers.roomTypeId,
              count: 1,
            }),
            context('v'),
          )
        ).error,
      ),
    ).toBe('NotAnEstablishmentManager');
  });
});
