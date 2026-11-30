import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { InMemoryEstablishments } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';
import { PublishEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/PublishEstablishment/PublishEstablishmentCommandEvent';
import { PublishEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/PublishEstablishment/PublishEstablishmentCommandHandler';

import { DescribeEstablishmentCommandEvent } from './DescribeEstablishmentCommandEvent';
import { DescribeEstablishmentCommandHandler } from './DescribeEstablishmentCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function stored(permission: Permission | null) {
  const establishments = new InMemoryEstablishments();
  const opened = Establishment.open({
    organisation: { id: 'org-1', ownerId: 'owner-1', traderDeclared: true },
    by: { id: new Id('owner-1'), permission: 'owner' },
    details: { name: 'Hotel Azul', description: '', address: 'Rua 1', receptionHours: null },
    place: { city: 'Porto', country: 'PT', currency: 'EUR' },
    countries: ['PT'],
    at: NOW,
  }).data as Establishment;
  await establishments.save(opened);
  const actors: IEstablishmentActors = {
    organisation: async () => null,
    permissionIn: async () => permission,
    organisationIdsOf: async () => [],
  };
  return { establishments, actors, id: opened._id.value };
}

describe('DescribeEstablishmentCommandHandler and PublishEstablishmentCommandHandler (the hotels storm)', () => {
  it('describes and publishes the establishment for a manager of its organisation, saved at the next version', async () => {
    const { establishments, actors, id } = await stored('manager');
    const describe = new DescribeEstablishmentCommandHandler(establishments, actors, () => NOW);
    const described = await describe.execute(
      DescribeEstablishmentCommandEvent.set({
        establishmentId: id,
        name: 'Hotel Verde',
        description: 'Green',
        address: 'Rua 2',
        receptionHours: { from: '08:00', to: '20:00' },
      }),
      context('manager-1'),
    );
    expect(described.data).toEqual({ id });
    const publish = new PublishEstablishmentCommandHandler(establishments, actors, () => NOW);
    expect(
      (await publish.execute(PublishEstablishmentCommandEvent.set({ establishmentId: id }), context('m'))).data,
    ).toEqual({ id });
    expect(establishments.kept.get(id)).toMatchObject({
      name: 'Hotel Verde',
      receptionHours: { from: '08:00', to: '20:00' },
      status: 'published',
      version: 3,
    });
  });

  it('refuses a viewer and an establishment that is not there', async () => {
    const { establishments, actors, id } = await stored('viewer');
    const describe = new DescribeEstablishmentCommandHandler(establishments, actors, () => NOW);
    const body = { name: 'X', description: '', address: 'Rua' };
    expect(
      typeOf(
        (await describe.execute(DescribeEstablishmentCommandEvent.set({ establishmentId: id, ...body }), context('v')))
          .error,
      ),
    ).toBe('NotAnEstablishmentManager');
    expect(
      typeOf(
        (
          await describe.execute(
            DescribeEstablishmentCommandEvent.set({ establishmentId: 'nope', ...body }),
            context('v'),
          )
        ).error,
      ),
    ).toBe('NotFound');
    const publish = new PublishEstablishmentCommandHandler(establishments, actors, () => NOW);
    expect(
      typeOf(
        (await publish.execute(PublishEstablishmentCommandEvent.set({ establishmentId: id }), context('v'))).error,
      ),
    ).toBe('NotAnEstablishmentManager');
    expect(establishments.kept.get(id)?.status).toBe('draft');
  });
});
