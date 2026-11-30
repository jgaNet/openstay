import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { InMemoryEstablishments } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { OpenEstablishmentCommandEvent } from './OpenEstablishmentCommandEvent';
import { OpenEstablishmentCommandHandler } from './OpenEstablishmentCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

function handler(permission: Permission | null, traderDeclared = true, exists = true) {
  const establishments = new InMemoryEstablishments();
  const actors: IEstablishmentActors = {
    organisation: async id => (exists ? { id, ownerId: 'owner-1', traderDeclared } : null),
    permissionIn: async () => permission,
    organisationIdsOf: async () => [],
  };
  // Listings says which countries a listing may be in; Hotels reads nothing else of it here.
  const listings: IUnitListings = {
    find: async () => null,
    findMany: async () => [],
    countries: async () => ['ES', 'FR', 'PT'],
  };
  return {
    instance: new OpenEstablishmentCommandHandler(establishments, actors, listings, () => NOW),
    establishments,
  };
}

const open = (overrides: Record<string, unknown> = {}) =>
  OpenEstablishmentCommandEvent.set({
    organisationId: 'org-1',
    name: 'Hotel Azul',
    description: '',
    address: 'Rua Azul 1',
    city: 'Porto',
    country: 'PT',
    ...overrides,
  });

describe('OpenEstablishmentCommandHandler (the hotels storm)', () => {
  it('opens a draft for a manager of an organisation whose owner declared its trader information, in euros when none is said', async () => {
    const { instance, establishments } = handler('manager');
    const result = await instance.execute(open(), context('manager-1'));
    expect(result.isSuccess()).toBe(true);
    const { id } = result.data as { id: string };
    expect(establishments.kept.get(id)).toMatchObject({
      organisationId: 'org-1',
      hostId: 'owner-1',
      currency: 'EUR',
      status: 'draft',
      openedAt: NOW.toISOString(),
      receptionHours: null,
    });
  });

  it('refuses a caller nobody signed in, an organisation that is not there, one with no trader information, and a viewer', async () => {
    expect(typeOf((await handler('owner').instance.execute(open(), context())).error)).toBe('NotAllowed');
    expect(typeOf((await handler('owner', true, false).instance.execute(open(), context('a'))).error)).toBe('NotFound');
    expect(typeOf((await handler('owner', false).instance.execute(open(), context('a'))).error)).toBe(
      'TraderInformationRequired',
    );
    expect(typeOf((await handler('viewer').instance.execute(open(), context('a'))).error)).toBe(
      'NotAnEstablishmentManager',
    );
    expect(typeOf((await handler('owner').instance.execute(open({ name: '' }), context('a'))).error)).toBe(
      'InvalidEstablishmentName',
    );
  });

  it('opens it only in a country Listings accepts for a listing, refusing a malformed code and one not in the list by name (the room-type-description storm)', async () => {
    const { instance, establishments } = handler('owner');
    expect(typeOf((await instance.execute(open({ country: 'ZZ' }), context('a'))).error)).toBe(
      'InvalidEstablishmentCountry',
    );
    expect(typeOf((await instance.execute(open({ country: 'BR' }), context('a'))).error)).toBe(
      'InvalidEstablishmentCountry',
    );
    expect(typeOf((await instance.execute(open({ country: 'pt' }), context('a'))).error)).toBe(
      'InvalidEstablishmentCountry',
    );
    expect(establishments.kept.size).toBe(0);
    expect((await instance.execute(open({ country: 'ES' }), context('a'))).isSuccess()).toBe(true);
  });
});
