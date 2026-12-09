import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { EstablishmentLocation } from '@Contexts/Hotels/Domain/Establishment/EstablishmentLocation';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryEstablishments, InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { IUnitListings, UnitListing } from '@Contexts/Hotels/Application/Ports/IUnitListings';

import { AttachUnitCommandEvent } from './AttachUnitCommandEvent';
import { AttachUnitCommandHandler } from './AttachUnitCommandHandler';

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

const listings = (...found: UnitListing[]): IUnitListings => ({
  find: async id => found.find(each => each.id === id) ?? null,
  findMany: async ids => found.filter(each => ids.includes(each.id)),
  countries: async () => ['PT'],
});
const listing = (id: string, organisationId: string | null = 'org-1', status = 'published'): UnitListing => ({
  id,
  organisationId,
  status,
  coverPhotoUrl: null,
  hostId: 'host-1',
});

describe('AttachUnitCommandHandler (the hotels storm)', () => {
  it('attaches a listing of the organisation as the type’s last unit', async () => {
    const h = await hotel('manager', 1);
    const instance = new AttachUnitCommandHandler(
      h.roomTypes,
      h.establishments,
      listings(listing('flat-1')),
      h.actors,
      () => NOW,
    );
    const attach = AttachUnitCommandEvent.set({
      establishmentId: h.establishmentId,
      roomTypeId: h.roomTypeId,
      listingId: 'flat-1',
    });
    expect((await instance.execute(attach, context('m'))).data).toEqual({ unitId: 'flat-1' });
    expect(h.roomTypes.kept.get(h.roomTypeId)?.unitIds).toEqual([...h.unitIds, 'flat-1']);
  });

  it('announces the unit at the establishment’s point when it is placed (the establishment-location storm)', async () => {
    const h = await hotel('owner');
    const establishment = (await h.establishments.findById(h.establishmentId))!;
    const point = EstablishmentLocation.create({ latitude: 41.14, longitude: -8.61 }).data as EstablishmentLocation;
    establishment.locate(owner, point, [], NOW);
    await h.establishments.save(establishment);
    const published: { name: string; payload: Record<string, unknown> }[] = [];
    const recording = {
      auth: { subjectId: 'owner-1', role: Role.USER },
      afterCommit: (callback: () => void) => callback(),
      eventBus: { publish: (event: { name: string; payload: Record<string, unknown> }) => published.push(event) },
    } as unknown as ExecutionContext;
    const instance = new AttachUnitCommandHandler(
      h.roomTypes,
      h.establishments,
      listings(listing('flat-1')),
      h.actors,
      () => NOW,
    );
    await instance.execute(
      AttachUnitCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, listingId: 'flat-1' }),
      recording,
    );
    expect(published.map(each => [each.name, each.payload.location])).toEqual([
      ['UnitAttachedEvent', { latitude: 41.14, longitude: -8.61 }],
    ]);
  });

  it('refuses a listing that is not there, of another organisation, archived, or already a unit of another type', async () => {
    const h = await hotel('owner', 1);
    const instance = new AttachUnitCommandHandler(
      h.roomTypes,
      h.establishments,
      listings(listing('theirs', 'org-2'), listing('old', 'org-1', 'archived'), listing(h.unitIds[0])),
      h.actors,
      () => NOW,
    );
    const attach = (listingId: string) =>
      instance.execute(
        AttachUnitCommandEvent.set({ establishmentId: h.establishmentId, roomTypeId: h.roomTypeId, listingId }),
        context('o'),
      );
    expect(typeOf((await attach('nope')).error)).toBe('NotFound');
    expect(typeOf((await attach('theirs')).error)).toBe('ListingNotInOrganisation');
    expect(typeOf((await attach('old')).error)).toBe('ListingArchived');
    expect(typeOf((await attach(h.unitIds[0])).error)).toBe('ListingAlreadyAUnit');
  });
});
