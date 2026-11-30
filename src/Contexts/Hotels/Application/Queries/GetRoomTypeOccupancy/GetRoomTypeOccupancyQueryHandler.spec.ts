import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { GetMyEstablishmentsQueryHandler } from '@Contexts/Hotels/Application/Queries/GetMyEstablishments/GetMyEstablishmentsQueryHandler';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';

import { GetRoomTypeOccupancyQueryHandler } from './GetRoomTypeOccupancyQueryHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const queries = {
  findRoomType: async (_: string, id: string) =>
    id === 'type-1' ? { id, organisationId: 'org-1', unitIds: ['u1', 'u2'] } : null,
  findByOrganisations: async (ids: string[]) => ids.map(id => ({ id: `est-of-${id}` })),
} as unknown as IEstablishmentQueries;
const actors: IEstablishmentActors = {
  organisation: async () => null,
  permissionIn: async accountId => (accountId === 'viewer-1' ? 'viewer' : null),
  organisationIdsOf: async accountId => (accountId === 'viewer-1' ? ['org-1', 'org-2'] : []),
};
const nights: IUnitNights = {
  statesOf: async () =>
    new Map([
      ['u1', ['booked', 'free']],
      ['u2', ['blocked', 'free']],
    ]),
};

describe('GetRoomTypeOccupancyQueryHandler and GetMyEstablishmentsQueryHandler (the hotels storm)', () => {
  it('answers each night of the type to a member of its organisation, counted over its units', async () => {
    const handler = new GetRoomTypeOccupancyQueryHandler(queries, actors, nights, () => NOW);
    const query = { establishmentId: 'est-1', roomTypeId: 'type-1', from: '2027-03-01', to: '2027-03-03' };
    expect((await handler.handle(query, context('viewer-1'))).data).toEqual([
      { date: '2027-03-01', units: 2, free: 0, booked: 1, blocked: 1 },
      { date: '2027-03-02', units: 2, free: 2, booked: 0, blocked: 0 },
    ]);
    expect((await handler.handle(query, context('stranger'))).error?.type).toBe('NotAnEstablishmentMember');
    expect((await handler.handle(query, context())).error?.type).toBe('NotAllowed');
    expect((await handler.handle({ ...query, roomTypeId: 'nope' }, context('viewer-1'))).error?.type).toBe('NotFound');
    expect((await handler.handle({ ...query, to: '2027-03-01' }, context('viewer-1'))).error?.type).toBe(
      'InvalidNights',
    );
  });

  it('answers the establishments of every organisation the account is in', async () => {
    const handler = new GetMyEstablishmentsQueryHandler(queries, actors);
    expect((await handler.handle({}, context('viewer-1'))).data).toEqual([
      { id: 'est-of-org-1' },
      { id: 'est-of-org-2' },
    ]);
    expect((await handler.handle({}, context('stranger'))).data).toEqual([]);
    expect((await handler.handle({}, context())).error?.type).toBe('NotAllowed');
  });
});
