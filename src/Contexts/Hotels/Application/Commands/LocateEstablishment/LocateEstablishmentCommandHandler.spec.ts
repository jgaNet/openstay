import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { LocateEstablishmentCommandEvent } from './LocateEstablishmentCommandEvent';
import { LocateEstablishmentCommandHandler } from './LocateEstablishmentCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const owner = { id: new Id('owner-1'), permission: 'owner' as const };
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** A context whose facts reach the bus once the command succeeded, kept here. */
function context(id?: string) {
  const published: { name: string; payload: Record<string, unknown> }[] = [];
  const ctx = {
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: Record<string, unknown> }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

/** An establishment of org-1 with two room types, of two units and one, stored; the actors answer `permission`. */
async function hotel(permission: Permission | null) {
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
  await establishments.save(establishment);
  const unitIds: string[] = [];
  for (const units of [2, 1]) {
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
    unitIds.push(...(roomType.addUnits(owner, units, null, NOW).data as string[]));
    await roomTypes.save(roomType);
  }
  const actors: IEstablishmentActors = {
    organisation: async () => null,
    permissionIn: async () => permission,
    organisationIdsOf: async () => [],
  };
  const handler = new LocateEstablishmentCommandHandler(establishments, roomTypes, actors, () => NOW);
  return { establishments, handler, id: establishment._id.value, unitIds };
}

const locate = (establishmentId: string, latitude: unknown, longitude: unknown) =>
  LocateEstablishmentCommandEvent.set({
    establishmentId,
    latitude: latitude as number,
    longitude: longitude as number,
  });

describe('LocateEstablishmentCommandHandler (the establishment-location storm)', () => {
  it('places the establishment for a manager, naming every unit of every room type, and records nothing for the same point', async () => {
    const h = await hotel('manager');
    const first = context('manager-1');
    expect((await h.handler.execute(locate(h.id, 41.14, -8.61), first.ctx)).data).toEqual({ id: h.id });
    expect(first.published).toEqual([
      expect.objectContaining({
        name: 'EstablishmentLocatedEvent',
        payload: {
          establishmentId: h.id,
          unitIds: h.unitIds,
          latitude: 41.14,
          longitude: -8.61,
          by: 'manager-1',
          at: NOW.toISOString(),
        },
      }),
    ]);
    expect(h.establishments.kept.get(h.id)?.location).toEqual({ latitude: 41.14, longitude: -8.61 });

    const again = context('manager-1');
    expect((await h.handler.execute(locate(h.id, 41.14, -8.61), again.ctx)).isSuccess()).toBe(true);
    expect(again.published).toEqual([]);

    const moved = context('manager-1');
    await h.handler.execute(locate(h.id, 41.15, -8.62), moved.ctx);
    expect(moved.published.map(each => [each.payload.latitude, each.payload.longitude])).toEqual([[41.15, -8.62]]);
    expect(h.establishments.kept.get(h.id)?.location).toEqual({ latitude: 41.15, longitude: -8.62 });
  });

  it('refuses a point out of range by name, a viewer, an establishment that is not there and a caller nobody signed in', async () => {
    const h = await hotel('viewer');
    const refusal = async (event: LocateEstablishmentCommandEvent, id?: string) =>
      typeOf((await h.handler.execute(event, context(id).ctx)).error);
    expect(await refusal(locate(h.id, 91, 0), 'v')).toBe('InvalidEstablishmentLocation');
    expect(await refusal(locate(h.id, 0, -180.5), 'v')).toBe('InvalidEstablishmentLocation');
    expect(await refusal(locate(h.id, Number.NaN, 0), 'v')).toBe('InvalidEstablishmentLocation');
    expect(await refusal(locate(h.id, 41.14, -8.61), 'v')).toBe('NotAnEstablishmentManager');
    expect(await refusal(locate('nope', 41.14, -8.61), 'v')).toBe('NotFound');
    expect(await refusal(locate(h.id, 41.14, -8.61))).toBe('NotAllowed');
    expect(h.establishments.kept.get(h.id)?.location).toBeNull();
  });
});
