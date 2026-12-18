import { IResult, Result } from '@Architecture/Domain';

import { GeocodedAddress, IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { AddressNotFound, GeocodingUnavailable } from '@Contexts/Listings/Application/GeocodingExceptions';

export interface BanAddressGeocoderOptions {
  /** The HTTP client, `fetch` when not given: the tests give a fake, and never the network. */
  fetch?: typeof fetch;
  /** The search endpoint of the Géoplateforme's geocoder, which serves the Base Adresse Nationale. */
  endpoint?: string;
  /** The deadline of the request: 5 seconds when not given. */
  timeoutMs?: number;
  /** The lowest score a result is taken at, from 0 to 1: 0.5 when not given. */
  minScore?: number;
}

const ENDPOINT = 'https://data.geopf.fr/geocodage/search';

type BanAnswer = {
  features?: {
    geometry?: { coordinates?: [number, number] };
    properties?: { score?: number; city?: string; postcode?: string };
  }[];
};

/**
 * Addresses in France placed by the Base Adresse Nationale, through the Géoplateforme's geocoder (free, no key): the best result
 * of a search, taken when its score is at least `minScore`. Another country is `GeocodingUnavailable`, as is a geocoder that does
 * not answer in time or answers what cannot be read; no result, or none good enough, is `AddressNotFound`.
 */
export class BanAddressGeocoder implements IAddressGeocoder {
  readonly #fetch: typeof fetch;
  readonly #endpoint: string;
  readonly #timeoutMs: number;
  readonly #minScore: number;

  constructor(options: BanAddressGeocoderOptions = {}) {
    this.#fetch = options.fetch ?? fetch;
    this.#endpoint = options.endpoint ?? ENDPOINT;
    this.#timeoutMs = options.timeoutMs ?? 5000;
    this.#minScore = options.minScore ?? 0.5;
  }

  async locate(address: string, country: string): Promise<IResult<GeocodedAddress>> {
    if (country !== 'FR') return Result.fail(new GeocodingUnavailable(country, 'only addresses in France are placed'));
    const query = address.trim();
    if (query.length < 3) return Result.fail(new AddressNotFound(address));

    const url = new URL(this.#endpoint);
    url.searchParams.set('q', query.slice(0, 200));
    url.searchParams.set('limit', '1');
    url.searchParams.set('index', 'address');
    let answer: BanAnswer;
    try {
      const response = await this.#fetch(url.href, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new GeocodingUnavailable(country, `the geocoder answered ${response.status}`));
      }
      answer = (await response.json()) as BanAnswer;
    } catch (error) {
      return Result.fail(new GeocodingUnavailable(country, error instanceof Error ? error.message : 'no answer'));
    }

    const best = answer.features?.[0];
    const [longitude, latitude] = best?.geometry?.coordinates ?? [];
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return Result.fail(new AddressNotFound(address));
    if ((best?.properties?.score ?? 0) < this.#minScore) return Result.fail(new AddressNotFound(address));
    const postcode = best?.properties?.postcode;
    return Result.ok({
      latitude,
      longitude,
      city: best?.properties?.city ?? null,
      postalCode: typeof postcode === 'string' && postcode ? postcode : null,
    });
  }
}
