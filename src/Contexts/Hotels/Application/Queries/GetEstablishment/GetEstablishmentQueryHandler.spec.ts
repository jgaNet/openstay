import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { GetRoomTypeQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomType/GetRoomTypeQueryHandler';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { EstablishmentView, RoomTypeView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

import { GetEstablishmentQueryHandler } from './GetEstablishmentQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const establishment = (status: 'draft' | 'published'): EstablishmentView => ({
  id: 'est-1',
  organisationId: 'org-1',
  name: 'Hotel Azul',
  description: '',
  address: 'Rua 1',
  receptionHours: null,
  city: 'Porto',
  country: 'PT',
  currency: 'EUR',
  location: null,
  status,
  roomTypes: [],
  language: 'pt',
  translations: [{ language: 'en', description: 'A blue house' }],
});
const roomType = (status: 'draft' | 'published'): RoomTypeView => ({
  id: 'type-1',
  establishmentId: 'est-1',
  establishmentName: 'Hotel Azul',
  organisationId: 'org-1',
  establishmentStatus: status,
  city: 'Porto',
  country: 'PT',
  location: { latitude: 41.14, longitude: -8.61 },
  name: 'Double',
  description: '',
  capacity: 2,
  nightlyPrice: 9000,
  currency: 'EUR',
  unitIds: ['u1'],
  language: 'pt',
  translations: [{ language: 'fr', name: 'Chambre double', description: 'Vue sur le fleuve' }],
});

function handlers(status: 'draft' | 'published', members: Record<string, Permission>) {
  const queries = {
    findView: async (id: string) => (id === 'est-1' ? establishment(status) : null),
    findRoomType: async (_: string, id: string) => (id === 'type-1' ? roomType(status) : null),
  } as unknown as IEstablishmentQueries;
  const actors: IEstablishmentActors = {
    organisation: async () => null,
    permissionIn: async accountId => members[accountId] ?? null,
    organisationIdsOf: async () => [],
  };
  return {
    establishment: new GetEstablishmentQueryHandler(queries, actors),
    roomType: new GetRoomTypeQueryHandler(queries, actors),
  };
}

describe('GetEstablishmentQueryHandler and GetRoomTypeQueryHandler (the hotels storm)', () => {
  it('answers a published establishment and its types to anyone', async () => {
    const { establishment, roomType } = handlers('published', {});
    expect((await establishment.handle({ establishmentId: 'est-1' }, context())).data?.status).toBe('published');
    expect(
      (await roomType.handle({ establishmentId: 'est-1', roomTypeId: 'type-1' }, context())).data?.unitIds,
    ).toEqual(['u1']);
  });

  it('answers the texts in the language the reader matches best, else in their own, and lists every translation (ADR 126)', async () => {
    const { establishment, roomType } = handlers('published', {});
    const english = await establishment.handle(
      { establishmentId: 'est-1', acceptLanguage: 'en-GB,en;q=0.8' },
      context(),
    );
    expect(english.data).toMatchObject({ language: 'en', description: 'A blue house' });
    const german = await establishment.handle({ establishmentId: 'est-1', acceptLanguage: 'de' }, context());
    expect(german.data).toMatchObject({ language: 'pt', description: '' });
    const french = await roomType.handle(
      { establishmentId: 'est-1', roomTypeId: 'type-1', acceptLanguage: 'fr-CH' },
      context(),
    );
    expect(french.data).toMatchObject({
      language: 'fr',
      name: 'Chambre double',
      description: 'Vue sur le fleuve',
      translations: [{ language: 'fr', name: 'Chambre double', description: 'Vue sur le fleuve' }],
    });
    expect((await roomType.handle({ establishmentId: 'est-1', roomTypeId: 'type-1' }, context())).data?.name).toBe(
      'Double',
    );
  });

  it('answers a draft to a member of its organisation only; to anyone else it does not exist', async () => {
    const { establishment, roomType } = handlers('draft', { 'viewer-1': 'viewer' });
    expect((await establishment.handle({ establishmentId: 'est-1' }, context('viewer-1'))).isSuccess()).toBe(true);
    expect((await establishment.handle({ establishmentId: 'est-1' }, context('stranger'))).error?.type).toBe(
      'NotFound',
    );
    expect((await establishment.handle({ establishmentId: 'est-1' }, context())).error?.type).toBe('NotFound');
    expect((await roomType.handle({ establishmentId: 'est-1', roomTypeId: 'type-1' }, context())).error?.type).toBe(
      'NotFound',
    );
    expect(
      (await roomType.handle({ establishmentId: 'est-1', roomTypeId: 'nope' }, context('viewer-1'))).error?.type,
    ).toBe('NotFound');
  });
});
