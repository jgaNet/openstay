import { ExecutionContext } from '@Architecture/Application';

import { HostPageListingRead, HostPageRead } from '@Contexts/Listings/Domain/HostPage/HostPageReadModels';

import { GetHostPageQueryHandler } from './GetHostPageQueryHandler';

const listing = (id: string, overrides: Partial<HostPageListingRead> = {}): HostPageListingRead => ({
  id,
  hostId: 'host-1',
  organisationId: null,
  status: 'published',
  listed: true,
  unit: false,
  title: `Listing ${id}`,
  city: 'Porto',
  coverPhoto: `https://photos.example/${id}.jpg`,
  nightlyPrice: 9000,
  currency: 'EUR',
  free: false,
  ...overrides,
});

function handler(page: HostPageRead | null, trader: { legalName: string } | null = null) {
  return new GetHostPageQueryHandler(
    { findByName: async () => page, findByOwners: async () => [] },
    { organisationName: async (id: string) => (id === 'org-1' ? 'Agence du Port' : null) } as never,
    { traderOf: async () => (trader ? { ...trader, registrationNumber: 'X', address: 'Y' } : null) } as never,
    {
      findRatings: async () =>
        new Map([['b', { cleanliness: 5, accuracy: 5, communication: 4, overall: 4.7, count: 3 }]]),
    },
    () => new Date('2026-12-12T10:00:00.000Z'),
  );
}

const anyone = {} as ExecutionContext;

describe('GetHostPageQueryHandler (the direct-channel storm)', () => {
  it('answers the page’s name, its cards in the order shown with their rating, and nothing private', async () => {
    const read = await handler({
      id: 'page-1',
      name: 'casa-azul',
      owner: { kind: 'account', id: 'host-1' },
      picked: ['b', 'gone', 'a'],
      listings: [listing('a'), listing('b'), listing('c', { status: 'suspended' })],
    }).execute({ name: 'casa-azul' }, anyone);

    expect(read.isSuccess() && read.data).toEqual({
      name: 'casa-azul',
      ownerName: null,
      listings: [
        {
          id: 'b',
          title: 'Listing b',
          city: 'Porto',
          coverPhoto: 'https://photos.example/b.jpg',
          nightlyPrice: 9000,
          currency: 'EUR',
          free: false,
          rating: { overall: 4.7, count: 3 },
        },
        expect.objectContaining({ id: 'a', rating: null }),
      ],
    });
  });

  it('names the owner by what Port Ouvert already shows of it: an organisation’s name, a professional host’s legal name', async () => {
    const organisation = await handler({
      id: 'page-1',
      name: 'agence',
      owner: { kind: 'organisation', id: 'org-1' },
      picked: null,
      listings: [],
    }).execute({ name: 'agence' }, anyone);
    expect(organisation.isSuccess() && organisation.data.ownerName).toBe('Agence du Port');

    const trader = await handler(
      { id: 'page-2', name: 'casa', owner: { kind: 'account', id: 'host-1' }, picked: null, listings: [] },
      { legalName: 'Casa Lda' },
    ).execute({ name: 'casa' }, anyone);
    expect(trader.isSuccess() && trader.data.ownerName).toBe('Casa Lda');
  });

  it('answers a name no page has as not found', async () => {
    const read = await handler(null).execute({ name: 'nobody' }, anyone);
    expect(read.isFailure() && read.error.type).toBe('NotFound');
  });
});
