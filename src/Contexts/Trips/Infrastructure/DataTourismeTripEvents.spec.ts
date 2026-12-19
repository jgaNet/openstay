import { DataTourismeTripEvents } from './DataTourismeTripEvents';

/** Events from DATAtourisme (ADR 189): read whatever shape its texts come in, only http(s) links, a failure TourismUnavailable. */
const answering =
  (status: number, body: unknown, asked: { url: string; headers: Record<string, string> }[] = []): typeof fetch =>
  async (input, init) => {
    asked.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };

const DAYS = { from: '2027-07-01', to: '2027-07-05' };
const AT = { lat: 47.21837, lng: -1.55362 };

const CONCERT = {
  uuid: 'e-1',
  label: { fr: ['Concert au château'], en: ['Concert at the castle'] },
  type: ['schema:Event', 'https://www.datatourisme.fr/ontology/core#Concert'],
  hasDescription: [{ shortDescription: { fr: ['Un quatuor dans la cour.'] } }],
  takesPlaceAt: [
    { startDate: '2027-06-01', endDate: '2027-06-01' },
    { startDate: '2027-07-03', endDate: '2027-07-03', startTime: '20:30:00', endTime: '22:00:00' },
  ],
  isLocatedAt: [{ geo: { latitude: '47.2', longitude: -1.5 }, address: [{ addressLocality: 'Nantes' }] }],
  hasMainRepresentation: [{ hasRelatedResource: [{ locator: ['https://img.example/c.jpg'] }] }],
  hasContact: [{ homepage: ['javascript:alert(1)', 'https://chateau.example/concert'] }],
  hasBeenCreatedBy: { legalName: 'Office de tourisme' },
};

describe('DataTourismeTripEvents', () => {
  it('asks for the events around the point on the days, with its key, and reads them', async () => {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    const events = new DataTourismeTripEvents(
      'k-1',
      'https://dt.example/v1/',
      answering(200, { objects: [CONCERT] }, asked),
    );
    const read = await events.eventsAround(AT, 15, DAYS, 'en');
    expect(read.data).toEqual([
      {
        id: 'e-1',
        title: 'Concert at the castle',
        summary: 'Un quatuor dans la cour.',
        classes: ['Event', 'Concert'],
        firstDay: '2027-07-03',
        lastDay: '2027-07-03',
        startTime: '20:30',
        endTime: '22:00',
        place: { name: 'Nantes', lat: 47.2, lng: -1.5 },
        imageUrl: 'https://img.example/c.jpg',
        url: 'https://chateau.example/concert',
        publisher: 'Office de tourisme',
      },
    ]);
    const url = new URL(asked[0].url);
    expect(url.origin + url.pathname).toBe('https://dt.example/v1/entertainmentAndEvent');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      geo_distance: '47.21837,-1.55362,15km',
      filters: 'takesPlaceAt.endDate[gte]=2027-07-01 AND takesPlaceAt.startDate[lte]=2027-07-05',
      lang: 'en',
      page_size: '100',
    });
    expect(asked[0].headers['X-API-Key']).toBe('k-1');
  });

  it('reads plain strings, keeps no link that is not http or https, and leaves out what it cannot place', async () => {
    const plain = {
      uuid: 'e-2',
      label: 'Marché de nuit',
      type: 'Market',
      takesPlaceAt: { startDate: '2027-06-28', endDate: '2027-07-10' },
      isLocatedAt: { geo: { latitude: 47.3, longitude: -1.6 } },
      hasContact: { homepage: 'ftp://files.example/m' },
    };
    const read = await new DataTourismeTripEvents(
      'k',
      undefined,
      answering(200, {
        objects: [
          plain,
          { ...CONCERT, uuid: 'no-geo', isLocatedAt: [] },
          { ...CONCERT, uuid: 'other-days', takesPlaceAt: [{ startDate: '2027-08-01' }] },
          { ...CONCERT, uuid: undefined },
          { ...CONCERT, uuid: 'no-title', label: {} },
          'nonsense',
        ],
      }),
    ).eventsAround(AT, 15, DAYS, 'fr');
    expect(read.data).toEqual([
      {
        id: 'e-2',
        title: 'Marché de nuit',
        summary: null,
        classes: ['Market'],
        firstDay: '2027-06-28',
        lastDay: '2027-07-10',
        startTime: null,
        endTime: null,
        place: { name: 'Marché de nuit', lat: 47.3, lng: -1.6 },
        imageUrl: null,
        url: null,
        publisher: null,
      },
    ]);
  });

  it('is TourismUnavailable when DATAtourisme fails, refuses, or answers what is not read as events', async () => {
    const failing: typeof fetch = async () => {
      throw new Error('connection refused');
    };
    for (const fetcher of [failing, answering(401, { error: 'key' }), answering(200, { meta: {} })]) {
      const read = await new DataTourismeTripEvents('k', undefined, fetcher).eventsAround(AT, 15, DAYS, 'fr');
      expect(read.isFailure()).toBe(true);
      expect(read.error?.type).toBe('TourismUnavailable');
    }
  });
});
