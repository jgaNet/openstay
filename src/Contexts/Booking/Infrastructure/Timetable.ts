import { TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';

import { filesOfZip, rowsOf } from './TimetableFeed';

const DAY = 86_400;

/** The time to change trains in a station, in seconds. */
export const CHANGE_SECONDS = 5 * 60;

/** How far a station is looked for around a point, in kilometres: beyond it, nobody goes to that station for this journey. */
export const APPROACH_KM = 25;

/** How far apart two stations are still one change, in kilometres: across a city, by its own buses or metro. */
export const CROSS_CITY_KM = 8;

/**
 * The minutes it takes to go a distance to or from a station (ADR 177), estimated from the straight line: on foot up to 1.5 km, at
 * 4.5 km/h on a path 30 % longer; farther, by car or taxi, ten minutes to set off and park, then 45 km/h on such a road.
 */
export function approachMinutes(km: number): number {
  return km <= 1.5 ? (km * 1.3 * 60) / 4.5 : 10 + (km * 1.3 * 60) / 45;
}

/**
 * The time to go from one station to another nearby, in seconds: on foot up to 1.5 km, across a city by its own transport up to
 * 8 km (fifteen minutes and three a kilometre), the change itself on top.
 */
function crossingSeconds(km: number): number {
  const minutes = km <= 1.5 ? (km * 1.3 * 60) / 4.5 : 15 + km * 3;
  return Math.round(minutes * 60) + CHANGE_SECONDS;
}

/** The great-circle distance between two points, in kilometres. */
export function kilometres(a: TravelPoint, b: TravelPoint): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** A day's trains, as connections from one station to the next, sorted by departure, in seconds from the day's local midnight. */
interface Connections {
  from: Int32Array;
  to: Int32Array;
  departure: Int32Array;
  arrival: Int32Array;
  trip: Int32Array;
}

/**
 * A timetable (ADR 177): the stations of a GTFS feed (each stop gathered in its parent station), its trips as the stations they call
 * at with their times, and the days each runs. It answers the earliest arrival at every station from a point at a moment, within so
 * many minutes, by the connection scan: the day's connections in order of departure, each taken when its train is already
 * boarded or its station reached in time to change; then each station's neighbours across the city.
 */
export class Timetable {
  private readonly days = new Map<string, Connections>();

  private constructor(
    readonly timeZone: string,
    private readonly stations: TravelPoint[],
    private readonly neighbours: { station: number; seconds: number }[][],
    /** Each trip: its service, then its calls as [station, arrival, departure] after one another. */
    private readonly trips: { service: number; calls: Int32Array }[],
    /** Each day, `YYYYMMDD`, the services that run on it. */
    private readonly services: Map<string, Set<number>>,
  ) {}

  /** The timetable of a GTFS zip; a feed that cannot be read throws. */
  static fromZip(zip: Uint8Array): Timetable {
    const files = filesOfZip(zip, [
      'agency.txt',
      'stops.txt',
      'trips.txt',
      'stop_times.txt',
      'calendar.txt',
      'calendar_dates.txt',
    ]);
    const text = (name: string) => files.get(name) ?? '';
    if (!files.has('stops.txt') || !files.has('stop_times.txt') || !files.has('trips.txt'))
      throw new Error('A timetable has its stops, its trips and their stop times');

    let timeZone = 'Europe/Paris';
    rowsOf(text('agency.txt'), field => {
      if (field('agency_timezone')) timeZone = field('agency_timezone');
    });

    // Every stop is its parent station, which is where one changes trains.
    const parentOf = new Map<string, string>();
    const points = new Map<string, TravelPoint>();
    rowsOf(text('stops.txt'), field => {
      const id = field('stop_id');
      const parent = field('parent_station');
      if (parent) parentOf.set(id, parent);
      const latitude = Number(field('stop_lat'));
      const longitude = Number(field('stop_lon'));
      if (Number.isFinite(latitude) && Number.isFinite(longitude) && !parent) points.set(id, { latitude, longitude });
      else if (Number.isFinite(latitude) && Number.isFinite(longitude) && !points.has(parent))
        points.set(parent, { latitude, longitude });
    });
    const stationIndex = new Map<string, number>();
    const stations: TravelPoint[] = [];
    const stationOf = (stop: string): number | undefined => {
      const id = parentOf.get(stop) ?? stop;
      let index = stationIndex.get(id);
      if (index === undefined) {
        const point = points.get(id);
        if (!point) return undefined;
        index = stations.length;
        stations.push(point);
        stationIndex.set(id, index);
      }
      return index;
    };

    const serviceIndex = new Map<string, number>();
    const serviceOf = (id: string) => {
      let index = serviceIndex.get(id);
      if (index === undefined) serviceIndex.set(id, (index = serviceIndex.size));
      return index;
    };
    const tripIndex = new Map<string, number>();
    const tripServices: number[] = [];
    rowsOf(text('trips.txt'), field => {
      tripIndex.set(field('trip_id'), tripServices.length);
      tripServices.push(serviceOf(field('service_id')));
    });

    const calls: { sequence: number; station: number; arrival: number; departure: number }[][] = tripServices.map(
      () => [],
    );
    rowsOf(text('stop_times.txt'), field => {
      const trip = tripIndex.get(field('trip_id'));
      const station = stationOf(field('stop_id'));
      const arrival = secondsOf(field('arrival_time') || field('departure_time'));
      const departure = secondsOf(field('departure_time') || field('arrival_time'));
      if (trip === undefined || station === undefined || arrival === null || departure === null) return;
      calls[trip].push({ sequence: Number(field('stop_sequence')), station, arrival, departure });
    });
    const trips = calls.map((each, i) => {
      each.sort((a, b) => a.sequence - b.sequence);
      return {
        service: tripServices[i],
        calls: Int32Array.from(each.flatMap(c => [c.station, c.arrival, c.departure])),
      };
    });

    const services = new Map<string, Set<number>>();
    const on = (day: string) => {
      let set = services.get(day);
      if (!set) services.set(day, (set = new Set()));
      return set;
    };
    const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    rowsOf(text('calendar.txt'), field => {
      const service = serviceOf(field('service_id'));
      const start = dateOf(field('start_date'));
      const end = dateOf(field('end_date'));
      if (!start || !end) return;
      for (let day = start; day <= end; day = new Date(day.getTime() + DAY * 1000))
        if (field(WEEK[day.getUTCDay()]) === '1') on(dayKey(day)).add(service);
    });
    rowsOf(text('calendar_dates.txt'), field => {
      const service = serviceOf(field('service_id'));
      if (field('exception_type') === '1') on(field('date')).add(service);
      else if (field('exception_type') === '2') services.get(field('date'))?.delete(service);
    });

    return new Timetable(timeZone, stations, neighboursOf(stations), trips, services);
  }

  /**
   * The earliest arrival at each station, in seconds after the departure, from a point at a local day and second, within so many
   * seconds; `Infinity` where no train reaches in time. The stations within reach of the point are reached by approach.
   */
  arrivalsFrom(from: TravelPoint, day: string, second: number, within: number): Float64Array {
    const arrival = new Float64Array(this.stations.length).fill(Infinity);
    const ready = new Float64Array(this.stations.length).fill(Infinity);
    this.stations.forEach((station, i) => {
      const km = kilometres(from, station);
      if (km <= APPROACH_KM) arrival[i] = ready[i] = second + approachMinutes(km) * 60;
    });
    const end = second + within;
    // The night trains of the day before run on with times past midnight, read as times of this day, in one order with the day's.
    const days = [
      {
        connections: this.connectionsOn(previousDay(day)),
        shift: -DAY,
        next: 0,
        boarded: new Uint8Array(this.trips.length),
      },
      { connections: this.connectionsOn(day), shift: 0, next: 0, boarded: new Uint8Array(this.trips.length) },
    ];
    for (const each of days) {
      const departures = each.connections.departure;
      while (each.next < departures.length && departures[each.next] + each.shift < second) each.next++;
    }
    for (;;) {
      const pending = days.filter(each => each.next < each.connections.departure.length);
      if (pending.length === 0) break;
      const at = (each: (typeof days)[number]) => each.connections.departure[each.next] + each.shift;
      const take = pending.reduce((a, b) => (at(b) < at(a) ? b : a));
      const departure = at(take);
      if (departure > end) break;
      const c = take.next++;
      // A trip that runs on both days is two trains: each day's boarding is its own.
      const { connections, shift, boarded } = take;
      const trip = connections.trip[c];
      if (!boarded[trip] && ready[connections.from[c]] > departure) continue;
      boarded[trip] = 1;
      const to = connections.to[c];
      const reached = connections.arrival[c] + shift;
      if (reached < arrival[to]) {
        arrival[to] = reached;
        if (reached + CHANGE_SECONDS < ready[to]) ready[to] = reached + CHANGE_SECONDS;
        for (const near of this.neighbours[to])
          if (reached + near.seconds < ready[near.station]) ready[near.station] = reached + near.seconds;
      }
    }
    for (let i = 0; i < arrival.length; i++) arrival[i] -= second;
    return arrival;
  }

  /** The stations within reach of a point, each with its distance in kilometres. */
  stationsNear(point: TravelPoint): { station: number; km: number }[] {
    const near: { station: number; km: number }[] = [];
    this.stations.forEach((station, i) => {
      const km = kilometres(point, station);
      if (km <= APPROACH_KM) near.push({ station: i, km });
    });
    return near;
  }

  /** A day's connections, built once and kept for the days asked lately. */
  private connectionsOn(day: string): Connections {
    const kept = this.days.get(day);
    if (kept) return kept;
    const running = this.services.get(day) ?? new Set<number>();
    const rows: number[][] = [];
    this.trips.forEach((trip, t) => {
      if (!running.has(trip.service)) return;
      for (let i = 0; i + 3 < trip.calls.length; i += 3)
        rows.push([trip.calls[i], trip.calls[i + 3], trip.calls[i + 2], trip.calls[i + 4], t]);
    });
    rows.sort((a, b) => a[2] - b[2]);
    const connections: Connections = {
      from: Int32Array.from(rows, r => r[0]),
      to: Int32Array.from(rows, r => r[1]),
      departure: Int32Array.from(rows, r => r[2]),
      arrival: Int32Array.from(rows, r => r[3]),
      trip: Int32Array.from(rows, r => r[4]),
    };
    if (this.days.size >= 6) this.days.delete(this.days.keys().next().value as string);
    this.days.set(day, connections);
    return connections;
  }
}

/** Each station's neighbours across a city, with the time to cross to them; the stations are bucketed by tenth of a degree. */
function neighboursOf(stations: TravelPoint[]): { station: number; seconds: number }[][] {
  const cell = (p: TravelPoint) => `${Math.floor(p.latitude * 10)}:${Math.floor(p.longitude * 10)}`;
  const buckets = new Map<string, number[]>();
  stations.forEach((p, i) => {
    const key = cell(p);
    buckets.set(key, [...(buckets.get(key) ?? []), i]);
  });
  return stations.map((p, i) => {
    const near: { station: number; seconds: number }[] = [];
    const la = Math.floor(p.latitude * 10);
    const lo = Math.floor(p.longitude * 10);
    for (let dLa = -1; dLa <= 1; dLa++)
      for (let dLo = -2; dLo <= 2; dLo++)
        for (const j of buckets.get(`${la + dLa}:${lo + dLo}`) ?? []) {
          if (j === i) continue;
          const km = kilometres(p, stations[j]);
          if (km <= CROSS_CITY_KM) near.push({ station: j, seconds: crossingSeconds(km) });
        }
    return near;
  });
}

/** `HH:MM:SS`, the hours past 24 for a trip running on past midnight, in seconds; anything else `null`. */
function secondsOf(time: string): number | null {
  const parts = /^\s*(\d+):(\d\d):(\d\d)\s*$/.exec(time);
  return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : null;
}

function dateOf(day: string): Date | null {
  const parts = /^(\d{4})(\d{2})(\d{2})$/.exec(day.trim());
  return parts ? new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))) : null;
}

const dayKey = (day: Date) => day.toISOString().slice(0, 10).replace(/-/g, '');

function previousDay(day: string): string {
  const date = dateOf(day);
  return date ? dayKey(new Date(date.getTime() - DAY * 1000)) : day;
}
