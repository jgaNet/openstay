import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { TranslateRoomTypeCommandEvent } from './TranslateRoomTypeCommandEvent';
import { TranslateRoomTypeCommandHandler } from './TranslateRoomTypeCommandHandler';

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

describe('TranslateRoomTypeCommandHandler (the hotel-translations storm)', () => {
  it('writes the type in a language for a manager, naming its units, and refuses a language, a viewer and another establishment', async () => {
    const h = await hotel('manager', 2);
    const instance = new TranslateRoomTypeCommandHandler(h.roomTypes, h.actors, () => NOW);
    const published: { name: string; payload: unknown }[] = [];
    const ctx = {
      ...context('manager-1'),
      auth: { subjectId: 'manager-1', role: Role.USER },
      afterCommit: (callback: () => void) => callback(),
      eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
    } as unknown as ExecutionContext;
    const translate = (overrides: Record<string, unknown> = {}, by = ctx) =>
      instance.execute(
        TranslateRoomTypeCommandEvent.set({
          establishmentId: h.establishmentId,
          roomTypeId: h.roomTypeId,
          language: 'FR',
          name: ' Chambre double ',
          description: 'Vue sur le fleuve',
          ...overrides,
        }),
        by,
      );
    expect((await translate()).data).toEqual({ id: h.roomTypeId });
    expect(h.roomTypes.kept.get(h.roomTypeId)).toMatchObject({
      translations: [{ language: 'fr', name: 'Chambre double', description: 'Vue sur le fleuve' }],
    });
    expect(published).toEqual([
      expect.objectContaining({
        name: 'RoomTypeTranslatedEvent',
        payload: expect.objectContaining({ language: 'fr', unitIds: h.unitIds }),
      }),
    ]);
    expect(typeOf((await translate({ language: 'français' })).error)).toBe('InvalidRoomTypeLanguage');
    expect(typeOf((await translate({ name: '' })).error)).toBe('InvalidRoomTypeName');
    expect(typeOf((await translate({ establishmentId: 'other' })).error)).toBe('NotFound');
    const viewer = await hotel('viewer');
    expect(
      typeOf(
        (
          await new TranslateRoomTypeCommandHandler(viewer.roomTypes, viewer.actors, () => NOW).execute(
            TranslateRoomTypeCommandEvent.set({
              establishmentId: viewer.establishmentId,
              roomTypeId: viewer.roomTypeId,
              language: 'fr',
              name: 'Double',
              description: '',
            }),
            context('viewer-1'),
          )
        ).error,
      ),
    ).toBe('NotAnEstablishmentManager');
  });
});
