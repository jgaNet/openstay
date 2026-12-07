import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { AddRoomTypeCommandEvent } from './AddRoomTypeCommandEvent';
import { AddRoomTypeCommandHandler } from './AddRoomTypeCommandHandler';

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

const add = (establishmentId: string, overrides: Record<string, unknown> = {}) =>
  AddRoomTypeCommandEvent.set({
    establishmentId,
    name: 'Single',
    description: 'One guest',
    capacity: 1,
    nightlyPrice: 6000,
    ...overrides,
  });

describe('AddRoomTypeCommandHandler (the hotels storm)', () => {
  it('adds a type with the establishment’s place, organisation and host, for a manager', async () => {
    const h = await hotel('manager');
    const instance = new AddRoomTypeCommandHandler(h.establishments, h.roomTypes, h.actors, () => NOW);
    const result = await instance.execute(add(h.establishmentId), context('manager-1'));
    const { id } = result.data as { id: string };
    expect(h.roomTypes.kept.get(id)).toMatchObject({
      establishmentId: h.establishmentId,
      organisationId: 'org-1',
      hostId: 'owner-1',
      city: 'Porto',
      currency: 'EUR',
      name: 'Single',
      nightlyPrice: 6000,
      unitIds: [],
      language: null,
    });
    // Written in a language, the type keeps its tag, which its units take; a tag that is not a language is refused by name.
    const french = await instance.execute(add(h.establishmentId, { language: 'FR' }), context('manager-1'));
    expect(h.roomTypes.kept.get((french.data as { id: string }).id)).toMatchObject({ language: 'fr' });
    expect(
      typeOf((await instance.execute(add(h.establishmentId, { language: 'français' }), context('manager-1'))).error),
    ).toBe('InvalidRoomTypeLanguage');
  });

  it('refuses a viewer, a price below the floor and an establishment that is not there', async () => {
    const h = await hotel('viewer');
    const instance = new AddRoomTypeCommandHandler(h.establishments, h.roomTypes, h.actors, () => NOW);
    expect(typeOf((await instance.execute(add(h.establishmentId), context('v'))).error)).toBe(
      'NotAnEstablishmentManager',
    );
    expect(typeOf((await instance.execute(add(h.establishmentId, { nightlyPrice: 10 }), context('v'))).error)).toBe(
      'InvalidRoomTypePrice',
    );
    expect(typeOf((await instance.execute(add('nope'), context('v'))).error)).toBe('NotFound');
  });
});
