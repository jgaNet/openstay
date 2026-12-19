import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITripEvents, TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { ITripSights, SightsWanted, TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { kilometresApart, SIGHT_CLASSES } from '@Contexts/Trips/Domain/Trip/LocalEvents';
import { TourismUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

import { columnsOf, CsvReader, recordOf, TourismRecord } from './DataTourismeCsv';

/** How long a region's file is kept before it is read again, in hours: data.gouv.fr publishes them every day. */
export const FILES_REFRESH_HOURS = 24;

/** How long a proposal waits for a region still loading, in milliseconds, before it answers TourismUnavailable (asked again later). */
export const FILES_WAIT_MS = 20_000;

/** How long a region's file has to be read, in milliseconds, and the most bytes it is read to. */
export const FILES_TIMEOUT_MS = 900_000;
export const FILES_MAX_BYTES = 1_073_741_824;

/**
 * France's regions as DATAtourisme's files are cut (`datatourisme-reg-<code>.csv`), each by the box that holds it (south, north,
 * west, east, in degrees): a point is looked for in the files of every region whose box, widened by the distance asked, holds it.
 */
export const REGIONS: Record<string, [number, number, number, number]> = {
  ara: [44.1, 46.81, 2.06, 7.19], bfc: [46.15, 48.41, 2.84, 7.15], bre: [47.27, 48.9, -5.15, -1.01],
  cvl: [46.34, 48.95, 0.05, 3.13], cor: [41.33, 43.03, 8.53, 9.56], gde: [47.42, 50.17, 3.38, 8.24],
  hdf: [48.83, 51.09, 1.37, 4.26], idf: [48.12, 49.24, 1.44, 3.56], nor: [48.17, 50.08, -1.95, 1.8],
  naq: [42.77, 47.18, -1.79, 2.62], occ: [42.33, 45.05, -0.33, 4.85], pdl: [46.26, 48.57, -2.63, 0.92],
  pac: [42.98, 45.13, 4.23, 7.72], glp: [15.83, 16.52, -61.81, -61.0], mtq: [14.38, 14.88, -61.23, -60.81],
  guf: [2.11, 5.75, -54.6, -51.63], reu: [-21.39, -20.87, 55.21, 55.84], myt: [-13.0, -12.63, 45.02, 45.3],
}; // prettier-ignore

/** The regions whose files may hold the places within `km` of a point. */
export function regionsAround(point: { lat: number; lng: number }, km: number): string[] {
  const dLat = km / 111;
  const dLng = km / (111 * Math.max(0.2, Math.cos((point.lat * Math.PI) / 180)));
  return Object.entries(REGIONS)
    .filter(
      ([, [south, north, west, east]]) =>
        point.lat >= south - dLat && point.lat <= north + dLat && point.lng >= west - dLng && point.lng <= east + dLng,
    )
    .map(([code]) => code);
}

const EVENT_CLASS = 'EntertainmentAndEvent';
const SIGHTS = new Set<string>([...SIGHT_CLASSES.sites, ...SIGHT_CLASSES.food]);
const kept = (classes: string[]) => classes.some(name => name === EVENT_CLASS || SIGHTS.has(name));

type Region = { loadedAt: number; records: TourismRecord[] };

/**
 * Events and places to visit from DATAtourisme's files on data.gouv.fr (ADR 189), when no API key is configured: the dataset's
 * description at `DATATOURISME_FILES_URL` names each region's CSV, which is read as it comes, keeping only the events and the places
 * Akoste proposes, and kept for a day by the application's clock. The files carry neither pictures nor opening hours: a place's hours
 * are not known, and an event's time neither. A region not loaded within 20 seconds is TourismUnavailable while it goes on loading;
 * a region read a day ago answers at once while its new file is read, and keeps answering when that one fails.
 */
export class DataTourismeFiles implements ITripEvents, ITripSights {
  private readonly regions = new Map<string, Region>();
  private readonly loading = new Map<string, Promise<IResult<Region>>>();

  constructor(
    private readonly datasetUrl: string,
    private readonly clock: Clock,
    private readonly fetcher: typeof fetch = fetch,
    private readonly waitMs: number = FILES_WAIT_MS,
  ) {}

  async eventsAround(
    point: { lat: number; lng: number },
    km: number,
    days: { from: string; to: string },
  ): Promise<IResult<TripEvent[]>> {
    const records = await this.recordsAround(point, km);
    if (records.isFailure()) return Result.fail(records.error);
    const events: TripEvent[] = [];
    for (const record of records.data) {
      if (!record.classes.includes(EVENT_CLASS)) continue;
      const period = record.periods.find(p => p.to >= days.from && p.from <= days.to);
      if (!period) continue;
      events.push({
        id: record.id,
        title: record.title,
        summary: record.summary,
        classes: record.classes,
        firstDay: period.from,
        lastDay: period.to,
        startTime: null,
        endTime: null,
        place: { name: record.city ?? record.title, lat: record.lat, lng: record.lng },
        imageUrl: null,
        url: record.url,
        publisher: record.publisher,
      });
    }
    return Result.ok(events);
  }

  async sightsAround(
    point: { lat: number; lng: number },
    km: number,
    wanted: SightsWanted,
  ): Promise<IResult<TripSight[]>> {
    const records = await this.recordsAround(point, km);
    if (records.isFailure()) return Result.fail(records.error);
    const classes: readonly string[] = SIGHT_CLASSES[wanted];
    return Result.ok(
      records.data
        .filter(record => !record.classes.includes(EVENT_CLASS) && record.classes.some(name => classes.includes(name)))
        .map(record => ({
          id: record.id,
          title: record.title,
          summary: record.summary,
          classes: record.classes,
          place: { name: record.city ?? record.title, lat: record.lat, lng: record.lng },
          hours: [],
          imageUrl: null,
          url: record.url,
          publisher: record.publisher,
        })),
    );
  }

  /** The records of the regions around a point that lie within the distance. */
  private async recordsAround(point: { lat: number; lng: number }, km: number): Promise<IResult<TourismRecord[]>> {
    const codes = regionsAround(point, km);
    const loaded = await Promise.all(codes.map(code => this.region(code)));
    const failed = loaded.find(region => region.isFailure());
    if (failed && failed.isFailure()) return Result.fail(failed.error);
    const seen = new Set<string>();
    const records: TourismRecord[] = [];
    for (const region of loaded)
      for (const record of region.data?.records ?? [])
        if (!seen.has(record.id) && kilometresApart(point, record) <= km) {
          seen.add(record.id);
          records.push(record);
        }
    return Result.ok(records);
  }

  /** A region's records: kept a day, loaded once at a time, the last kept when a new load fails; a slow load is waited for a while. */
  private async region(code: string): Promise<IResult<Region>> {
    const now = this.clock().getTime();
    const current = this.regions.get(code);
    if (current && now - current.loadedAt < FILES_REFRESH_HOURS * 3_600_000) return Result.ok(current);
    let loading = this.loading.get(code);
    if (!loading) {
      loading = this.load(code, now).then(result => {
        this.loading.delete(code);
        if (result.isSuccess()) this.regions.set(code, result.data);
        return result;
      });
      this.loading.set(code, loading);
    }
    if (current) return Result.ok(current);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = await Promise.race([
      loading,
      new Promise<null>(resolve => (timer = setTimeout(() => resolve(null), this.waitMs))),
    ]);
    clearTimeout(timer);
    return waited ?? Result.fail(new TourismUnavailable(`the files of ${code} are loading: ask again in a minute`));
  }

  private async load(code: string, now: number): Promise<IResult<Region>> {
    try {
      const dataset = await this.fetcher(this.datasetUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!dataset.ok) return Result.fail(new TourismUnavailable(`data.gouv.fr answered ${dataset.status}`));
      const { resources } = (await dataset.json()) as { resources?: { title?: string; url?: string }[] };
      const file = (resources ?? []).find(r => r.title === `datatourisme-reg-${code}.csv`);
      if (!file?.url || !/^https?:\/\//.test(file.url)) return Result.ok({ loadedAt: now, records: [] });
      const response = await this.fetcher(file.url, { signal: AbortSignal.timeout(FILES_TIMEOUT_MS) });
      if (!response.ok || !response.body)
        return Result.fail(new TourismUnavailable(`the file of ${code} answered ${response.status}`));
      const records: TourismRecord[] = [];
      let read: ((row: string[]) => (name: string) => string) | null = null;
      const csv = new CsvReader(row => {
        if (!read) return void (read = columnsOf(row));
        const record = recordOf(read(row), kept);
        if (record) records.push(record);
      });
      const decoder = new TextDecoder('utf-8');
      let bytes = 0;
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        bytes += chunk.byteLength;
        if (bytes > FILES_MAX_BYTES) return Result.fail(new TourismUnavailable(`the file of ${code} is too large`));
        csv.push(decoder.decode(chunk, { stream: true }));
      }
      csv.push(decoder.decode());
      csv.end();
      return Result.ok({ loadedAt: now, records });
    } catch (error) {
      return Result.fail(new TourismUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }
}
