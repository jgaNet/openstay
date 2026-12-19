import { DataTourismeTripSights, hoursOf } from './DataTourismeTripSights';

/** Places to visit from DATAtourisme (ADR 189): the classes asked, their opening hours read whatever their shape, a failure TourismUnavailable. */
const answering =
  (status: number, body: unknown, asked: string[] = []): typeof fetch =>
  async input => {
    asked.push(String(input));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };

const AT = { lat: 47.21837, lng: -1.55362 };

const CASTLE = {
  uuid: 'p-1',
  label: { fr: ['Château des ducs de Bretagne'], en: ['Castle of the Dukes of Brittany'] },
  type: [
    'PlaceOfInterest',
    'https://www.datatourisme.fr/ontology/core#CulturalSite',
    'https://www.datatourisme.fr/ontology/core#Castle',
  ],
  hasDescription: [{ shortDescription: { fr: ['Un château au cœur de la ville.'] } }],
  isLocatedAt: [
    {
      geo: { latitude: 47.2161, longitude: -1.5497 },
      address: [{ addressLocality: 'Nantes' }],
      openingHoursSpecification: [
        {
          validFrom: '2027-01-01T00:00:00',
          validThrough: '2027-12-31T23:59:59',
          dayOfWeek: [{ label: { en: ['Tuesday'] } }, 'https://schema.org/Wednesday', 'Jeudi'],
          opens: '10:00:00',
          closes: '18:00:00',
        },
      ],
    },
  ],
  hasMainRepresentation: [{ hasRelatedResource: [{ locator: ['https://img.example/castle.jpg'] }] }],
  hasContact: [{ homepage: ['https://chateau.example/'] }],
  hasBeenCreatedBy: { legalName: 'Le Voyage à Nantes' },
};

describe('DataTourismeTripSights', () => {
  it('asks for the places of the classes wanted around the point, and reads them with their hours', async () => {
    const asked: string[] = [];
    const read = await new DataTourismeTripSights(
      'k-1',
      'https://dt.example/v1',
      answering(200, { objects: [CASTLE] }, asked),
    ).sightsAround(AT, 10, 'sites', 'en');
    expect(read.data).toEqual([
      {
        id: 'p-1',
        title: 'Castle of the Dukes of Brittany',
        summary: 'Un château au cœur de la ville.',
        classes: ['PlaceOfInterest', 'CulturalSite', 'Castle'],
        place: { name: 'Nantes', lat: 47.2161, lng: -1.5497 },
        hours: [{ from: '2027-01-01', through: '2027-12-31', weekdays: [2, 3, 4], opens: '10:00', closes: '18:00' }],
        imageUrl: 'https://img.example/castle.jpg',
        url: 'https://chateau.example/',
        publisher: 'Le Voyage à Nantes',
      },
    ]);
    const url = new URL(asked[0]);
    expect(url.pathname).toBe('/v1/placeOfInterest');
    expect(url.searchParams.get('geo_distance')).toBe('47.21837,-1.55362,10km');
    expect(url.searchParams.get('filters')).toContain('type=CulturalSite OR type=NaturalHeritage');
    expect(url.searchParams.get('fields')).toContain('isLocatedAt.openingHoursSpecification');
  });

  it('asks for the places to eat when they are wanted, and leaves out a place with no point', async () => {
    const asked: string[] = [];
    const read = await new DataTourismeTripSights(
      'k',
      undefined,
      answering(
        200,
        {
          objects: [{ ...CASTLE, uuid: 'nowhere', isLocatedAt: [{ address: [{ addressLocality: 'Nantes' }] }] }],
        },
        asked,
      ),
    ).sightsAround(AT, 3, 'food', 'fr');
    expect(read.data).toEqual([]);
    expect(new URL(asked[0]).searchParams.get('filters')).toContain('type=Restaurant OR type=GourmetRestaurant');
  });

  it('reads no hours when none are given, and every day when a period names none', () => {
    expect(hoursOf([{ geo: {} }])).toEqual([]);
    expect(hoursOf({ openingHoursSpecification: { opens: '09:30' } })).toEqual([
      { from: null, through: null, weekdays: [], opens: '09:30', closes: null },
    ]);
  });

  it('is TourismUnavailable when DATAtourisme fails or answers what is not read as places', async () => {
    for (const fetcher of [answering(503, {}), answering(200, { meta: {} })]) {
      const read = await new DataTourismeTripSights('k', undefined, fetcher).sightsAround(AT, 10, 'sites', 'fr');
      expect(read.error?.type).toBe('TourismUnavailable');
    }
  });
});
