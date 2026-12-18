import { Clock } from '@SharedKernel/Application/Clock';

import { TimetableTravelTimes } from '@Contexts/Booking/Infrastructure/TimetableTravelTimes';

/** A zip of the files given, each stored as it is: what a GTFS feed is, at its smallest. */
function zipOf(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

/**
 * A small network on a meridian: A at 44°, B at 44.5°, C at 45°, D 3.3 km north of C across its city, E and X farther. On Friday
 * 15 January 2027 a train goes A → B → C at 9:10, and one leaves C two minutes after it arrives (too soon to change); one leaves D
 * at 10:40, half an hour after the arrival at C (the crossing); a faster one from A is cancelled that day; a night train of the 14th
 * reaches B at 0:30 on the 15th.
 */
const FEED = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Rail,https://rail.example,Europe/Paris\n',
  'stops.txt': [
    'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station',
    'SA:A,"A, the start",44.0,3.0,1,',
    'SP:A,A,44.0,3.0,0,SA:A',
    'SA:B,B,44.5,3.0,1,',
    'SP:B,B,44.5,3.0,0,SA:B',
    'SA:C,C,45.0,3.0,1,',
    'SP:C,C,45.0,3.0,0,SA:C',
    'SA:D,D,45.03,3.0,1,',
    'SP:D,D,45.03,3.0,0,SA:D',
    'SA:E,E,46.0,4.0,1,',
    'SP:E,E,46.0,4.0,0,SA:E',
    'SA:X,X,46.0,2.0,1,',
    'SP:X,X,46.0,2.0,0,SA:X',
    'SA:N,N,43.5,3.0,1,',
    'SP:N,N,43.5,3.0,0,SA:N',
  ].join('\n'),
  'trips.txt': ['route_id,service_id,trip_id', 'r,S1,T1', 'r,S1,T2', 'r,S1,T3', 'r,S2,T4', 'r,S0,T5'].join('\n'),
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'T1,09:10:00,09:10:00,SP:A,1',
    'T1,09:40:00,09:41:00,SP:B,2',
    'T1,10:10:00,10:10:00,SP:C,3',
    'T2,10:12:00,10:12:00,SP:C,1',
    'T2,11:00:00,11:00:00,SP:X,2',
    'T3,10:40:00,10:40:00,SP:D,1',
    'T3,11:30:00,11:30:00,SP:E,2',
    'T4,09:15:00,09:15:00,SP:A,1',
    'T4,09:45:00,09:45:00,SP:C,2',
    'T5,23:50:00,23:50:00,SP:N,1',
    'T5,24:30:00,24:30:00,SP:B,2',
  ].join('\n'),
  'calendar_dates.txt': [
    'service_id,date,exception_type',
    'S1,20270115,1',
    'S2,20270115,1',
    'S2,20270115,2',
    'S0,20270114,1',
  ].join('\n'),
};

const at = (iso: string) => new Date(iso);
const A = { latitude: 44.0, longitude: 3.0 };
const B = { latitude: 44.5, longitude: 3.0 };
const C = { latitude: 45.0, longitude: 3.0 };
const E = { latitude: 46.0, longitude: 4.0 };
const X = { latitude: 46.0, longitude: 2.0 };
const N = { latitude: 43.5, longitude: 3.0 };
// 9:00 in Paris, in winter.
const nine = { mode: 'transit' as const, within: 240, departAt: at('2027-01-15T08:00:00Z') };

describe('TimetableTravelTimes (ADR 177)', () => {
  const clock: Clock = () => at('2027-01-15T08:00:00Z');

  it('takes the trains from the departure on, changes across a city, and misses a change too short', async () => {
    const times = new TimetableTravelTimes(async () => zipOf(FEED), clock);
    const answered = await times.minutesFrom(A, [B, C, E, X], nine);
    // B at 9:40, C at 10:10; E by D across C's city at 11:30; X only by a train left two minutes after the arrival.
    expect(answered.data).toEqual([40, 70, 150, null]);
  });

  it('walks to a listing close by, keeps no listing beyond the minutes, and runs no service cancelled that day', async () => {
    const times = new TimetableTravelTimes(async () => zipOf(FEED), clock);
    const near = { latitude: 44.009, longitude: 3.0 };
    // 1 km on foot: 1.3 km at 4.5 km/h, 17.3 minutes; C at 70 minutes is past an hour, and the 9:15 that would reach it is cancelled.
    expect((await times.minutesFrom(A, [near, C], { ...nine, within: 60 })).data).toEqual([18, null]);
  });

  it('reaches a station by car from farther, and runs a night train of the day before past midnight', async () => {
    const times = new TimetableTravelTimes(async () => zipOf(FEED), clock);
    // From 10 km south of N, at 0:00 on the 15th: ten minutes and 10 × 1.3 km at 45 km/h to N, too late for the 23:50 of the 14th.
    const south = { latitude: 43.41, longitude: 3.0 };
    const midnight = { ...nine, departAt: at('2027-01-14T23:00:00Z') };
    expect((await times.minutesFrom(south, [B], midnight)).data).toEqual([null]);
    // From N itself at 23:45 on the 14th, B is reached at 0:30 on the 15th.
    const late = { ...nine, departAt: at('2027-01-14T22:45:00Z') };
    expect((await times.minutesFrom(N, [B], late)).data).toEqual([45]);
  });

  it('loads the timetable once, again after a week by the clock, and keeps the last one when a load fails', async () => {
    let now = at('2027-01-15T08:00:00Z');
    let loads = 0;
    let failing = false;
    const times = new TimetableTravelTimes(
      async () => {
        loads++;
        if (failing) throw new Error('the address did not answer');
        return zipOf(FEED);
      },
      () => now,
    );
    await Promise.all([times.minutesFrom(A, [C], nine), times.minutesFrom(A, [C], nine)]);
    expect(loads).toBe(1);
    now = at('2027-01-22T07:00:00Z');
    await times.minutesFrom(A, [C], nine);
    expect(loads).toBe(1);
    now = at('2027-01-22T09:00:00Z');
    failing = true;
    expect((await times.minutesFrom(A, [C], nine)).data).toEqual([70]);
    expect(loads).toBe(2);
  });

  it('is unavailable with no timetable loaded, and times nothing but public transport', async () => {
    const broken = new TimetableTravelTimes(async () => new Uint8Array([1, 2, 3]), clock);
    expect((await broken.minutesFrom(A, [C], nine)).error?.type).toBe('TravelTimesUnavailable');
    const times = new TimetableTravelTimes(async () => zipOf(FEED), clock);
    expect((await times.minutesFrom(A, [C], { ...nine, mode: 'driving' })).error?.type).toBe(
      'TravelTimesNotConfigured',
    );
  });
});
