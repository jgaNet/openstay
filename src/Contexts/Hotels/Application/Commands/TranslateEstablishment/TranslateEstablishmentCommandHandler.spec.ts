import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { TranslateEstablishmentCommandEvent } from './TranslateEstablishmentCommandEvent';
import { TranslateEstablishmentCommandHandler } from './TranslateEstablishmentCommandHandler';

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

describe('TranslateEstablishmentCommandHandler (the hotel-translations storm)', () => {
  it('writes the description in a language for the owner, and refuses a language, a description too long and a viewer', async () => {
    const h = await hotel('owner');
    const instance = new TranslateEstablishmentCommandHandler(h.establishments, h.actors, () => NOW);
    const translate = (overrides: Record<string, unknown> = {}) =>
      instance.execute(
        TranslateEstablishmentCommandEvent.set({
          establishmentId: h.establishmentId,
          language: 'en',
          description: 'By the river',
          ...overrides,
        }),
        context('owner-1'),
      );
    expect((await translate()).data).toEqual({ id: h.establishmentId });
    expect(h.establishments.kept.get(h.establishmentId)).toMatchObject({
      translations: [{ language: 'en', description: 'By the river' }],
    });
    expect(typeOf((await translate({ language: 'anglais' })).error)).toBe('InvalidEstablishmentLanguage');
    expect(typeOf((await translate({ description: 'x'.repeat(5001) })).error)).toBe('InvalidEstablishmentDescription');
    expect(typeOf((await translate({ establishmentId: 'nope' })).error)).toBe('NotFound');
    const viewer = await hotel('viewer');
    const refused = await new TranslateEstablishmentCommandHandler(
      viewer.establishments,
      viewer.actors,
      () => NOW,
    ).execute(
      TranslateEstablishmentCommandEvent.set({
        establishmentId: viewer.establishmentId,
        language: 'en',
        description: '',
      }),
      context('viewer-1'),
    );
    expect(typeOf(refused.error)).toBe('NotAnEstablishmentManager');
  });
});
