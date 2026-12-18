import { BanAddressGeocoder } from './BanAddressGeocoder';

const typeOf = (error: unknown) => (error as { type: string }).type;

/** A geocoder over a fake network answering `answer` to every search; every address asked recorded. */
function geocoder(answer: () => Response | Promise<Response>) {
  const asked: URL[] = [];
  const subject = new BanAddressGeocoder({
    fetch: async input => {
      asked.push(new URL(String(input)));
      return answer();
    },
    timeoutMs: 1000,
  });
  return { asked, subject };
}

const found = (score: number) =>
  Response.json({
    type: 'FeatureCollection',
    features: [
      {
        geometry: { type: 'Point', coordinates: [-1.095782, 46.081523] },
        properties: {
          label: '12 Boulevard de la Mer 17340 Châtelaillon-Plage',
          score,
          city: 'Châtelaillon-Plage',
          postcode: '17340',
        },
      },
    ],
  });

describe('BanAddressGeocoder', () => {
  it('places an address in France at the best result, latitude and longitude in that order, with its town and its postcode', async () => {
    const { asked, subject } = geocoder(() => found(0.96));
    const result = await subject.locate('12 boulevard de la Mer, 17340 Châtelaillon-Plage', 'FR');

    expect(result.data).toEqual({
      latitude: 46.081523,
      longitude: -1.095782,
      city: 'Châtelaillon-Plage',
      postalCode: '17340',
    });
    expect(asked[0].origin + asked[0].pathname).toBe('https://data.geopf.fr/geocodage/search');
    expect(asked[0].searchParams.get('q')).toBe('12 boulevard de la Mer, 17340 Châtelaillon-Plage');
    expect(asked[0].searchParams.get('limit')).toBe('1');
  });

  it('refuses an address it finds nothing for, or nothing it is sure enough of, as AddressNotFound', async () => {
    expect(
      typeOf((await geocoder(() => Response.json({ features: [] })).subject.locate('nowhere at all', 'FR')).error),
    ).toBe('AddressNotFound');
    expect(typeOf((await geocoder(() => found(0.3)).subject.locate('12 rue vague', 'FR')).error)).toBe(
      'AddressNotFound',
    );
  });

  it('asks nothing for a country other than France, nor for a blank address', async () => {
    const outside = geocoder(() => found(0.96));
    expect(typeOf((await outside.subject.locate('Rua Augusta 1, Lisboa', 'PT')).error)).toBe('GeocodingUnavailable');
    expect(typeOf((await outside.subject.locate('  ', 'FR')).error)).toBe('AddressNotFound');
    expect(outside.asked).toHaveLength(0);
  });

  it('refuses as GeocodingUnavailable when the geocoder fails, does not answer, or answers what cannot be read', async () => {
    const failing = [
      () => new Response('busy', { status: 503 }),
      () => Promise.reject(new Error('ECONNRESET')),
      () => new Response('<html>', { status: 200 }),
    ];
    for (const answer of failing) {
      expect(typeOf((await geocoder(answer).subject.locate('12 boulevard de la Mer', 'FR')).error)).toBe(
        'GeocodingUnavailable',
      );
    }
  });
});
