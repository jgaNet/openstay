import { CsvReader, columnsOf, recordOf } from './DataTourismeCsv';
import { DataTourismeFiles, regionsAround } from './DataTourismeFiles';

/**
 * Events and places from DATAtourisme's files (ADR 189): a CSV read as it comes, only the events and the places proposed kept, the
 * regions around a point loaded once a day, a slow one TourismUnavailable while it loads, a failing one answered by the last read.
 */
const HEADER =
  'Nom_du_POI,Categories_de_POI,Latitude,Longitude,Adresse_postale,Code_postal_et_commune,Periodes_regroupees,Covid19_mesures_specifiques,Createur_de_la_donnee,SIT_diffuseur,Date_de_mise_a_jour,Contacts_du_POI,Classements_du_POI,Description,URI_ID_du_POI';
const CORE = 'https://www.datatourisme.fr/ontology/core#';
const line = (cells: string[]) => cells.map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',');
const row = (title: string, classes: string[], lat: number, lng: number, periods: string, more: Partial<Record<string, string>> = {}) =>
  line([
    title,
    classes.map(c => CORE + c).join('|'),
    String(lat),
    String(lng),
    '',
    '44000#Nantes',
    periods,
    '',
    more.creator ?? 'Office de tourisme',
    'Apidae',
    '2026-12-01',
    more.contacts ?? '#https://example.org/a<>https://example.org/b',
    '',
    more.description ?? 'Une description, "avec" des guillemets\net une ligne.',
    `https://data.datatourisme.fr/13/${more.id ?? title.toLowerCase().replace(/\W+/g, '-')}`,
  ]); // prettier-ignore

const CSV = [
  HEADER,
  row(
    'Fête de la musique',
    ['EntertainmentAndEvent', 'Concert'],
    47.219,
    -1.55,
    '2027-06-21<->2027-06-21|2027-07-02<->2027-07-01',
    { id: 'e-1' },
  ),
  row('Château', ['PlaceOfInterest', 'CulturalSite', 'Castle'], 47.216, -1.549, '', { id: 's-1', contacts: '#' }),
  row('Le Bistrot', ['PlaceOfInterest', 'FoodEstablishment', 'Restaurant'], 47.218, -1.555, '', { id: 'f-1' }),
  row('Hôtel', ['PlaceOfInterest', 'Accommodation', 'Hotel'], 47.218, -1.555, '', { id: 'h-1' }),
  row('Loin', ['PlaceOfInterest', 'CulturalSite'], 48.5, -1.5, '', { id: 'far' }),
  row('', ['PlaceOfInterest', 'CulturalSite'], 47.218, -1.555, ''),
].join('\r\n');

/** A fake data.gouv.fr: the dataset's description names the file of Pays de la Loire; the file is sent in small pieces. */
function dataGouv(csv: string | (() => Promise<string>), asked: string[] = []): typeof fetch {
  return async input => {
    const url = String(input);
    asked.push(url);
    if (url.endsWith('/dataset'))
      return Response.json({
        resources: [
          { title: 'datatourisme-reg-pdl.csv', url: 'https://static.example/pdl.csv' },
          { title: 'datatourisme-reg-bre.csv', url: 'javascript:alert(1)' },
        ],
      });
    const text = typeof csv === 'string' ? csv : await csv();
    const bytes = new TextEncoder().encode(text);
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
          controller.close();
        },
      }),
    );
  };
}

const NANTES = { lat: 47.218, lng: -1.554 };

describe('DataTourismeCsv', () => {
  it('reads quoted fields, doubled quotes and line breaks, whatever the pieces it is given', () => {
    const rows: string[][] = [];
    const csv = new CsvReader(r => rows.push(r));
    const text = 'a,"b, ""c""\nd",e\r\nf,,g\n';
    for (const c of text) csv.push(c);
    csv.end();
    expect(rows).toEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['f', '', 'g'],
    ]);
  });

  it('keeps a row as a record by its columns: its classes, its first page, its commune, its periods', () => {
    const rows: string[][] = [];
    const csv = new CsvReader(r => rows.push(r));
    csv.push(CSV);
    csv.end();
    const field = columnsOf(rows[0]);
    expect(recordOf(field(rows[1]), () => true)).toEqual({
      id: 'e-1',
      title: 'Fête de la musique',
      classes: ['EntertainmentAndEvent', 'Concert'],
      lat: 47.219,
      lng: -1.55,
      city: 'Nantes',
      summary: 'Une description, "avec" des guillemets et une ligne.',
      url: 'https://example.org/a',
      publisher: 'Office de tourisme',
      periods: [
        { from: '2027-06-21', to: '2027-06-21' },
        { from: '2027-07-02', to: '2027-07-02' },
      ],
    });
    expect(recordOf(field(rows[2]), () => true)?.url).toBeNull();
    expect(recordOf(field(rows[2]), () => false)).toBeNull();
    expect(recordOf(field(rows[6]), () => true)).toBeNull();
  });

  it('finds the regions whose files may hold a point, borders included', () => {
    expect(regionsAround(NANTES, 15)).toEqual(['bre', 'naq', 'pdl']);
    expect(regionsAround({ lat: 48.8566, lng: 2.3522 }, 15)).toContain('idf');
    expect(regionsAround({ lat: -21.1, lng: 55.5 }, 15)).toEqual(['reu']);
  });
});

describe('DataTourismeFiles', () => {
  it('answers the events and the places around a point from the regions’ files, read once a day', async () => {
    const asked: string[] = [];
    let now = Date.parse('2027-06-01T08:00:00Z');
    const files = new DataTourismeFiles('https://data.example/dataset', () => new Date(now), dataGouv(CSV, asked));
    const events = await files.eventsAround(NANTES, 15, { from: '2027-06-20', to: '2027-06-25' });
    expect(events.data).toEqual([
      {
        id: 'e-1',
        title: 'Fête de la musique',
        summary: 'Une description, "avec" des guillemets et une ligne.',
        classes: ['EntertainmentAndEvent', 'Concert'],
        firstDay: '2027-06-21',
        lastDay: '2027-06-21',
        startTime: null,
        endTime: null,
        place: { name: 'Nantes', lat: 47.219, lng: -1.55 },
        imageUrl: null,
        url: 'https://example.org/a',
        publisher: 'Office de tourisme',
      },
    ]);
    expect((await files.eventsAround(NANTES, 15, { from: '2027-08-01', to: '2027-08-05' })).data).toEqual([]);
    const sites = await files.sightsAround(NANTES, 10, 'sites');
    expect(sites.data?.map(s => [s.id, s.hours])).toEqual([['s-1', []]]);
    expect((await files.sightsAround(NANTES, 3, 'food')).data?.map(s => s.id)).toEqual(['f-1']);
    // One read of Pays de la Loire's file (the description names none for Nouvelle-Aquitaine, and Bretagne's address is not
    // http(s)), until a day has passed.
    expect(asked.filter(url => url.endsWith('/dataset'))).toHaveLength(3);
    expect(asked.filter(url => url.endsWith('pdl.csv'))).toHaveLength(1);
    // A day later, the last file read answers at once while the new one is read.
    now += 25 * 3_600_000;
    expect((await files.sightsAround(NANTES, 10, 'sites')).data?.map(s => s.id)).toEqual(['s-1']);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(asked.filter(url => url.endsWith('pdl.csv'))).toHaveLength(2);
  });

  it('is TourismUnavailable while a region loads too slowly, then answers once it is read', async () => {
    let release: (text: string) => void = () => undefined;
    const slow = new Promise<string>(resolve => (release = resolve));
    const files = new DataTourismeFiles(
      'https://data.example/dataset',
      () => new Date(),
      dataGouv(() => slow),
      20,
    );
    const first = await files.sightsAround(NANTES, 10, 'sites');
    expect(first.error?.type).toBe('TourismUnavailable');
    release(CSV);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect((await files.sightsAround(NANTES, 10, 'sites')).data?.map(s => s.id)).toEqual(['s-1']);
  });

  it('keeps the last file read when a new one fails, and is TourismUnavailable when none was ever read', async () => {
    let now = Date.parse('2027-06-01T08:00:00Z');
    let failing = false;
    const ok = dataGouv(CSV);
    const fetcher: typeof fetch = async (input, init) => {
      if (failing && String(input).endsWith('.csv')) return new Response('', { status: 503 });
      return ok(input, init);
    };
    const files = new DataTourismeFiles('https://data.example/dataset', () => new Date(now), fetcher);
    expect((await files.sightsAround(NANTES, 10, 'sites')).data).toHaveLength(1);
    failing = true;
    now += 25 * 3_600_000;
    expect((await files.sightsAround(NANTES, 10, 'sites')).data).toHaveLength(1);
    const fresh = new DataTourismeFiles('https://data.example/dataset', () => new Date(now), fetcher);
    expect((await fresh.sightsAround(NANTES, 10, 'sites')).error?.type).toBe('TourismUnavailable');
  });
});
