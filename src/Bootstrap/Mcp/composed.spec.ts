import { MAP_TILES } from './apps';
import { loadExposures } from './exposure';
import {
  addDays,
  adviceOf,
  areaAround,
  cheapestOf,
  COMPOSED_BY_NAME,
  COMPOSED_TOOLS,
  gapsOf,
  hintsOf,
  mergePlaces,
  keptPlaceOf,
  whereOf,
  directionsTo,
  directionsThrough,
  tripDays,
  tripJourney,
  tripNow,
  stagesFrom,
  widenArea,
  windowsOf,
  type Ask,
} from './composed';

const nights = (from: string, free: boolean[]) =>
  free.map((available, index) => ({ date: addDays(from, index), available }));

describe('the assistant’s composed tools (ADR 171)', () => {
  it('ask only tools the server serves, and are named apart from them', () => {
    const served = new Set(loadExposures(process.cwd()).map(exposure => exposure.mcp.name));
    for (const composed of COMPOSED_TOOLS) {
      expect({ tool: composed.tool.name, served: served.has(composed.tool.name) }).toEqual({
        tool: composed.tool.name,
        served: false,
      });
      for (const asked of composed.asks)
        expect({ tool: composed.tool.name, asked, served: served.has(asked) }).toEqual({
          tool: composed.tool.name,
          asked,
          served: true,
        });
    }
  });

  it('find the stays of a length inside the runs of free nights, one after the other', () => {
    expect(windowsOf(nights('2027-05-01', [true, true, true, false, true, true, true, true, true, true]), 3)).toEqual([
      { checkIn: '2027-05-01', checkOut: '2027-05-04' },
      { checkIn: '2027-05-05', checkOut: '2027-05-08' },
      { checkIn: '2027-05-08', checkOut: '2027-05-11' },
    ]);
    expect(windowsOf(nights('2027-05-01', [true, true, false, true]), 3)).toEqual([]);
  });

  it('find the short gaps between two booked nights, not the free nights at either end', () => {
    expect(gapsOf(nights('2027-05-01', [true, false, true, false, true, true, true, false, true]))).toEqual([
      ['2027-05-03'],
    ]);
  });

  it('advise from the listing’s own figures, and say nothing a listing already does', () => {
    const free = nights(
      '2027-05-01',
      Array.from({ length: 60 }, () => true),
    );
    const listing = {
      id: 'l',
      title: 'Home',
      minNights: 1,
      lastMinute: null,
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
    };
    expect(adviceOf(listing, { occupancy: 0 }, free, '2027-05-01').map(advice => advice.kind)).toEqual([
      'last-minute',
      'long-stays',
      'low-occupancy',
    ]);
    const priced = {
      ...listing,
      lastMinute: { withinDays: 7, percent: 10 },
      discounts: { weeklyPercent: 10, monthlyPercent: 0 },
    };
    expect(adviceOf(priced, { occupancy: 90 }, free, '2027-05-01').map(advice => advice.kind)).toEqual(['high-demand']);
  });

  it('turn a point and a radius into the area a search reads, and widen an area by half its size each side', () => {
    const area = areaAround(45, 5, 111.195);
    expect(area.south).toBeCloseTo(44, 5);
    expect(area.north).toBeCloseTo(46, 5);
    expect(area.east - 5).toBeCloseTo(1 / Math.cos(Math.PI / 4), 4);
    expect(areaAround(89.9, 0, 300).north).toBe(90);
    expect(widenArea({ south: 44, west: 4, north: 46, east: 6 })).toEqual({ south: 43, west: 3, north: 47, east: 7 });
  });

  it('merge the places one listing from each in turn, each once, named by the place that found it first', () => {
    const merged = mergePlaces(
      [
        { label: 'A', listings: [{ id: '1' }, { id: '2' }, { id: '3' }] },
        { label: 'B', listings: [{ id: '2' }, { id: '4' }] },
      ],
      false,
    );
    expect(merged).toEqual([
      { id: '1', place: 'A' },
      { id: '2', place: 'B' },
      { id: '4', place: 'B' },
      { id: '3', place: 'A' },
    ]);
  });

  it('put a trip’s stages one after the other, each check-out the next check-in', () => {
    expect(stagesFrom('2027-05-01', [2, 3, 1])).toEqual([
      { checkIn: '2027-05-01', checkOut: '2027-05-03' },
      { checkIn: '2027-05-03', checkOut: '2027-05-06' },
      { checkIn: '2027-05-06', checkOut: '2027-05-07' },
    ]);
  });

  it('name a planned stage’s place for a kept trip: its label, city or region, its point or its area’s centre', () => {
    expect(keptPlaceOf({ city: 'Lyon' }, 0)).toEqual({ name: 'Lyon', lat: null, lng: null });
    expect(keptPlaceOf({ label: 'Le lac', latitude: 45.9, longitude: 6.13, radiusKm: 10 }, 1)).toEqual({
      name: 'Le lac',
      lat: 45.9,
      lng: 6.13,
    });
    expect(keptPlaceOf({ region: 'Bretagne', south: 47, west: -5, north: 49, east: -1 }, 2)).toEqual({
      name: 'Bretagne',
      lat: 48,
      lng: -3,
    });
    expect(keptPlaceOf({ latitude: 1, longitude: 2 }, 3)).toEqual({ name: '4', lat: 1, lng: 2 });
  });

  it('say where a planned stage is, for its route: its name and its point, its name alone, nothing for an unnamed area', () => {
    expect(whereOf({ city: 'Lyon' })).toEqual({ name: 'Lyon', lat: null, lng: null });
    expect(whereOf({ label: 'Le lac', latitude: 45.9, longitude: 6.13, radiusKm: 10 })).toEqual({
      name: 'Le lac',
      lat: 45.9,
      lng: 6.13,
    });
    expect(whereOf({ latitude: 1, longitude: 2 })).toEqual({ name: '', lat: 1, lng: 2 });
    expect(whereOf({ south: 47, west: -5, north: 49, east: -1 })).toBeNull();
    expect(directionsTo(null)).toBeNull();
    expect(directionsTo({ name: 'Saint-Malo <b>', lat: null, lng: null }, { name: '', lat: 48.1, lng: -1.68 })).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=48.1%2C-1.68&destination=Saint-Malo%20%3Cb%3E',
    );
  });

  it('route through several places in turn: the first the origin, the last the destination, at most nine between', () => {
    expect(directionsThrough([null, { name: '', lat: null, lng: null }])).toBeNull();
    expect(directionsThrough([{ name: 'Lyon', lat: null, lng: null }])).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Lyon',
    );
    const places = Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, lat: null, lng: null }));
    expect(directionsThrough(places)).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=P0&destination=P11&waypoints=' +
        encodeURIComponent('P1|P2|P3|P4|P5|P6|P7|P8|P9'),
    );
  });

  it('give each day with visits in places its route, from its stage through its visits in order and back, and its map', () => {
    const stages = [
      { label: 'Lyon', place: { name: 'Lyon', lat: 45.76, lng: 4.84 }, checkIn: '2027-05-01', checkOut: '2027-05-03' },
      {
        label: 'Annecy',
        place: { name: 'Annecy', lat: null, lng: null },
        checkIn: '2027-05-03',
        checkOut: '2027-05-06',
      },
    ];
    const visits = [
      {
        id: 'a',
        title: 'Halles',
        kind: 'shopping',
        day: '2027-05-02',
        time: '15:00',
        place: { name: 'Halles', lat: 45.763, lng: 4.85 },
      },
      {
        id: 'b',
        title: 'Fourvière',
        kind: 'culture',
        day: '2027-05-02',
        time: '09:00',
        place: { name: 'Fourvière', lat: null, lng: null },
      },
      {
        id: 'c',
        title: 'Parc',
        kind: 'nature',
        day: '2027-05-02',
        time: null,
        place: { name: 'Parc', lat: 45.77, lng: 4.85 },
      },
      {
        id: 'd',
        title: 'Pérouges',
        kind: 'culture',
        day: '2027-05-03',
        time: '11:00',
        place: { name: 'Pérouges', lat: 45.9, lng: 5.18 },
      },
      { id: 'e', title: 'Lecture', kind: 'other', day: '2027-05-04', time: null, place: null },
    ];
    expect(tripDays(stages, visits)).toEqual([
      {
        // A day at Lyon: from it, through the visits by time (the one without after), back to it; the map the points known.
        day: '2027-05-02',
        route:
          'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=45.76%2C4.84&waypoints=' +
          encodeURIComponent('Fourvière|45.763,4.85|45.77,4.85'),
        points: [
          { n: null, label: 'Lyon', kind: 'stage', lat: 45.76, lng: 4.84 },
          { n: 2, label: 'Halles', kind: 'shopping', lat: 45.763, lng: 4.85 },
          { n: 3, label: 'Parc', kind: 'nature', lat: 45.77, lng: 4.85 },
        ],
      },
      {
        // The day Lyon is left for Annecy: from Lyon, through the visit on the way, to Annecy.
        day: '2027-05-03',
        route:
          'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=Annecy&waypoints=' +
          encodeURIComponent('45.9,5.18'),
        points: [
          { n: null, label: 'Lyon', kind: 'stage', lat: 45.76, lng: 4.84 },
          { n: 1, label: 'Pérouges', kind: 'culture', lat: 45.9, lng: 5.18 },
        ],
      },
    ]);
  });

  it('give the whole trip its journey: a route through every stage in order, and its map, each stage numbered; none for one stage', () => {
    const stages = [
      { label: 'Lyon', place: { name: 'Lyon', lat: 45.76, lng: 4.84 } },
      { label: 'Annecy', place: { name: 'Annecy', lat: null, lng: null } },
      { label: 'Chamonix', place: { name: 'Chamonix', lat: 45.92, lng: 6.87 } },
    ];
    expect(tripJourney(stages)).toEqual({
      route:
        'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=45.92%2C6.87&waypoints=' +
        encodeURIComponent('Annecy'),
      points: [
        { n: 1, label: 'Lyon', kind: 'leg', lat: 45.76, lng: 4.84 },
        { n: 3, label: 'Chamonix', kind: 'leg', lat: 45.92, lng: 6.87 },
      ],
    });
    expect(tripJourney([stages[0]])).toBeNull();
  });

  it('total a trip from the cheapest option of each stage, only when every stage has one in one currency', () => {
    const option = (total: number, currency = 'EUR') => ({ total, currency });
    expect(cheapestOf([{ options: [option(300), option(200)] }, { options: [option(150)] }])).toEqual({
      total: 350,
      currency: 'EUR',
    });
    expect(cheapestOf([{ options: [option(300)] }, { options: [] }])).toBeNull();
    expect(cheapestOf([{ options: [option(300)] }, { options: [option(100, 'GBP')] }])).toBeNull();
  });

  it('plan a trip: each stage searched on its own dates, its options priced, a listing that refuses the stay left out', async () => {
    const asked: { tool: string; args: Record<string, unknown> }[] = [];
    const ask: Ask = async (tool, args) => {
      asked.push({ tool, args });
      if (tool === 'search_accommodations')
        return {
          data: {
            listings:
              args.city === 'Lyon'
                ? [
                    { id: 'a', title: 'A', photos: [{ url: 'p1' }, { url: 'p2' }] },
                    { id: 'b', title: 'B' },
                  ]
                : [],
          },
        };
      if (args.listingId === 'b') return { refusal: { error: 'StayTooShort', message: 'too short', status: 409 } };
      return { data: { total: 30000, currency: 'EUR' } };
    };
    const trip = COMPOSED_BY_NAME.get('plan_trip')!;
    const answer = await trip.compose(
      {
        start: '2027-05-01',
        stages: [
          { city: 'Lyon', nights: 2 },
          { city: 'Annecy', nights: 3 },
        ],
        guests: '2',
      },
      ask,
      '2027-04-01',
    );
    expect(answer).toEqual({
      data: {
        start: '2027-05-01',
        end: '2027-05-06',
        nights: 5,
        guests: '2',
        // The whole trip: from Lyon to Annecy; neither has its point here, so the map has none.
        journey: { route: 'https://www.google.com/maps/dir/?api=1&origin=Lyon&destination=Annecy', points: [] },
        map: MAP_TILES,
        stages: [
          {
            label: 'Lyon',
            found: 2,
            // Where the stage is, for its route on a map.
            place: { name: 'Lyon', lat: null, lng: null },
            // The route to the first stage, from where the person is.
            route: 'https://www.google.com/maps/dir/?api=1&destination=Lyon',
            checkIn: '2027-05-01',
            checkOut: '2027-05-03',
            nights: 2,
            options: [{ id: 'a', title: 'A', photos: [{ url: 'p1' }], total: 30000, currency: 'EUR' }],
          },
          {
            label: 'Annecy',
            found: 0,
            place: { name: 'Annecy', lat: null, lng: null },
            // The route to the next, from the stage before.
            route: 'https://www.google.com/maps/dir/?api=1&origin=Lyon&destination=Annecy',
            checkIn: '2027-05-03',
            checkOut: '2027-05-06',
            nights: 3,
            options: [],
          },
        ],
        cheapest: null,
        // The trip ready to keep: the stages create_trip takes, each its place by name and its days.
        keep: {
          stages: [
            { place: { name: 'Lyon', lat: null, lng: null }, checkIn: '2027-05-01', checkOut: '2027-05-03' },
            { place: { name: 'Annecy', lat: null, lng: null }, checkIn: '2027-05-03', checkOut: '2027-05-06' },
          ],
        },
      },
    });
    expect(asked.filter(each => each.tool === 'search_accommodations').map(each => each.args)).toEqual([
      { city: 'Lyon', checkIn: '2027-05-01', checkOut: '2027-05-03', guests: '2' },
      { city: 'Annecy', checkIn: '2027-05-03', checkOut: '2027-05-06', guests: '2' },
    ]);
  });

  it('refuse a trip by name: a start in the past, no stage, too many nights, a stage with no place', async () => {
    const trip = COMPOSED_BY_NAME.get('plan_trip')!;
    const ask: Ask = async () => ({ data: { listings: [] } });
    const refused = async (args: Record<string, unknown>) => {
      const answer = await trip.compose(args, ask, '2027-04-01');
      return 'refusal' in answer ? answer.refusal.error : 'answered';
    };
    const two = [
      { city: 'Lyon', nights: 2 },
      { city: 'Annecy', nights: 2 },
    ];
    expect(await refused({ start: '2027-03-31', stages: two })).toBe('InvalidTrip');
    expect(await refused({ start: '2027-05-01', stages: [] })).toBe('InvalidTrip');
    expect(await refused({ start: '2027-05-01', stages: two.slice(0, 1) })).toBe('answered');
    expect(await refused({ start: '2027-05-01', stages: [1, 2, 3, 4].map(n => ({ city: `C${n}`, nights: 12 })) })).toBe(
      'InvalidTrip',
    );
    expect(await refused({ start: '2027-05-01', stages: [{ nights: 2 }, two[1]] })).toBe('InvalidPlace');
    expect(await refused({ start: '2027-05-01', stages: two })).toBe('answered');
  });
  it('plan a kept trip (ADR 179): a stage with its booking answered with it, the others searched on their dates, the visits beside', async () => {
    const asked: { tool: string; args: Record<string, unknown> }[] = [];
    const ask: Ask = async (tool, args) => {
      asked.push({ tool, args });
      if (tool === 'get_trip')
        return {
          data: {
            id: 't1',
            name: 'Alpes',
            from: '2027-05-01',
            to: '2027-05-06',
            stages: [
              {
                id: 's1',
                place: { name: 'Lyon', lat: null, lng: null },
                checkIn: '2027-05-01',
                checkOut: '2027-05-03',
                nights: 2,
                booking: { id: 'b1', cancelled: false },
              },
              {
                id: 's2',
                place: { name: 'Annecy', lat: 45.9, lng: 6.13 },
                checkIn: '2027-05-03',
                checkOut: '2027-05-06',
                nights: 3,
                booking: null,
              },
            ],
            visits: [
              { id: 'v1', title: 'Le lac', day: '2027-05-04', place: { name: 'Lac d’Annecy', lat: 45.85, lng: 6.17 } },
              { id: 'v2', title: 'Marché', day: '2027-05-05', place: null },
            ],
          },
        };
      if (tool === 'search_accommodations') return { data: { listings: [{ id: 'a', title: 'A' }] } };
      return { data: { total: 45000, currency: 'EUR' } };
    };
    const answer = await COMPOSED_BY_NAME.get('plan_trip')!.compose({ tripId: 't1' }, ask, '2027-04-01');
    if (!('data' in answer)) throw new Error('refused');
    const stages = answer.data.stages as Record<string, unknown>[];
    expect(stages[0]).toEqual({
      stageId: 's1',
      booking: { id: 'b1', cancelled: false },
      bookedElsewhere: null,
      label: 'Lyon',
      place: { name: 'Lyon', lat: null, lng: null },
      route: 'https://www.google.com/maps/dir/?api=1&destination=Lyon',
      checkIn: '2027-05-01',
      checkOut: '2027-05-03',
      nights: 2,
      options: [],
    });
    expect(stages[1]).toMatchObject({
      stageId: 's2',
      booking: null,
      place: { name: 'Annecy', lat: 45.9, lng: 6.13 },
      route: 'https://www.google.com/maps/dir/?api=1&origin=Lyon&destination=45.9%2C6.13',
      checkIn: '2027-05-03',
      nights: 3,
    });
    expect(answer.data).toMatchObject({
      trip: { id: 't1', name: 'Alpes' },
      start: '2027-05-01',
      end: '2027-05-06',
      nights: 5,
      // Each visit with a place its route to it, from where the person is; one with none, no route.
      visits: [
        {
          id: 'v1',
          title: 'Le lac',
          day: '2027-05-04',
          place: { name: 'Lac d’Annecy', lat: 45.85, lng: 6.17 },
          route: 'https://www.google.com/maps/dir/?api=1&destination=45.85%2C6.17',
        },
        { id: 'v2', title: 'Marché', day: '2027-05-05', place: null, route: null },
      ],
      cheapest: { total: 45000, currency: 'EUR' },
    });
    expect(asked.filter(each => each.tool === 'search_accommodations').map(each => each.args)).toEqual([
      {
        south: '45.630204',
        west: '5.742313',
        north: '46.169796',
        east: '6.517687',
        checkIn: '2027-05-03',
        checkOut: '2027-05-06',
      },
    ]);
  });
  it('plan a kept trip: a stage booked elsewhere is answered with it, and not searched', async () => {
    const away = { name: 'Camping', address: null, reference: null };
    const tools: string[] = [];
    const ask: Ask = async tool => {
      tools.push(tool);
      if (tool === 'get_trip')
        return {
          data: {
            id: 't1',
            name: 'Alpes',
            from: '2027-05-01',
            to: '2027-05-03',
            stages: [
              {
                id: 's1',
                place: { name: 'Annecy', lat: null, lng: null },
                checkIn: '2027-05-01',
                checkOut: '2027-05-03',
                nights: 2,
                booking: null,
                bookedElsewhere: away,
              },
            ],
            visits: [],
          },
        };
      return { data: {} };
    };
    const answer = await COMPOSED_BY_NAME.get('plan_trip')!.compose({ tripId: 't1' }, ask, '2027-04-01');
    if (!('data' in answer)) throw new Error('refused');
    expect(answer.data.stages).toMatchObject([{ stageId: 's1', bookedElsewhere: away, options: [] }]);
    expect(answer.data.cheapest).toBeNull();
    expect(tools).toEqual(['get_trip']);
    expect(answer.data.now).toBeNull();
  });
  it('plan a kept trip from the day before it starts to its last day: its « now » for the view’s card, none when it is refused', async () => {
    const tools: string[] = [];
    let nowRefused = false;
    const ask: Ask = async (tool, args) => {
      tools.push(tool);
      if (tool === 'get_trip')
        return {
          data: {
            id: 't1',
            name: 'Alpes',
            from: '2027-05-01',
            to: '2027-05-03',
            stages: [
              {
                id: 's1',
                place: { name: 'Annecy', lat: 45.9, lng: 6.13 },
                checkIn: '2027-05-01',
                checkOut: '2027-05-03',
                nights: 2,
                booking: null,
                bookedElsewhere: { name: 'Camping', address: null, reference: null },
              },
            ],
            visits: [],
          },
        };
      if (tool === 'get_trip_now') {
        expect(args).toEqual({ tripId: 't1' });
        if (nowRefused) return { refusal: { error: 'NotATripMember', message: 'no', status: 403 } };
        return {
          data: {
            trip: { id: 't1', name: 'Alpes', from: '2027-05-01', to: '2027-05-03' },
            today: '2027-05-02',
            localTime: '10:00',
            phase: 'during',
            stage: { id: 's1', place: { name: 'Annecy', lat: 45.9, lng: 6.13 }, booking: null },
            nextStage: null,
            leaving: null,
            visits: [],
            weather: null,
            weatherMissing: 'WeatherNotConfigured',
            problems: [],
          },
        };
      }
      return { data: {} };
    };
    const plan = COMPOSED_BY_NAME.get('plan_trip')!;
    for (const day of ['2027-04-30', '2027-05-02', '2027-05-03']) {
      const answer = await plan.compose({ tripId: 't1' }, ask, day);
      if (!('data' in answer)) throw new Error('refused');
      expect(answer.data.now).toMatchObject({
        today: '2027-05-02',
        stay: null,
        payments: [],
        messages: [],
        dayRoute: null,
      });
    }
    for (const day of ['2027-04-29', '2027-05-04']) {
      tools.length = 0;
      const answer = await plan.compose({ tripId: 't1' }, ask, day);
      if (!('data' in answer)) throw new Error('refused');
      expect(answer.data.now).toBeNull();
      expect(tools).toEqual(['get_trip']);
    }
    nowRefused = true;
    const refused = await plan.compose({ tripId: 't1' }, ask, '2027-05-02');
    if (!('data' in refused)) throw new Error('refused');
    expect(refused.data.now).toBeNull();
    expect(refused.data.stages).toHaveLength(1);
  });
  it('what to do now: the trip under way, else the next; its « now » with each visit’s route and whether its time has passed', async () => {
    expect(
      tripNow(
        [
          { id: 'later', from: '2027-08-01', to: '2027-08-05' },
          { id: 'past', from: '2027-06-01', to: '2027-06-05' },
          { id: 'soon', from: '2027-07-10', to: '2027-07-12' },
        ],
        '2027-07-01',
      ),
    ).toBe('soon');
    expect(
      tripNow(
        [
          { id: 'on', from: '2027-06-28', to: '2027-07-02' },
          { id: 'soon', from: '2027-07-10', to: '2027-07-12' },
        ],
        '2027-07-01',
      ),
    ).toBe('on');
    expect(tripNow([{ id: 'past', from: '2027-06-01', to: '2027-06-05' }], '2027-07-01')).toBeUndefined();

    const asked: string[] = [];
    const annecy = { name: 'Annecy', lat: 45.9, lng: 6.13 };
    const ask: Ask = async (tool, args) => {
      asked.push(`${tool} ${JSON.stringify(args)}`);
      if (tool === 'get_my_trips') return { data: { items: [{ id: 't1', from: '2027-06-30', to: '2027-07-03' }] } };
      return {
        data: {
          trip: { id: 't1', name: 'Alpes', from: '2027-06-30', to: '2027-07-03' },
          today: '2027-07-01',
          localTime: '13:05',
          phase: 'during',
          stage: { id: 's1', place: annecy },
          nextStage: { id: 's2', place: { name: 'Chamonix', lat: null, lng: null } },
          visits: [
            { id: 'v1', title: 'Market', time: '09:00', place: { name: 'Vieille ville', lat: 45.89, lng: 6.12 } },
            { id: 'v2', title: 'Lake', time: '15:00', place: { name: 'Lac', lat: 45.85, lng: 6.17 } },
            { id: 'v3', title: 'Rest', time: null, place: null },
          ],
          weather: null,
          weatherMissing: 'WeatherNotConfigured',
          problems: [],
        },
      };
    };
    const answer = await COMPOSED_BY_NAME.get('what_to_do_now')!.compose({}, ask, '2027-07-01');
    if (!('data' in answer)) throw new Error('refused');
    expect(asked).toEqual(['get_my_trips {}', 'get_trip_now {"tripId":"t1"}']);
    expect((answer.data.visits as Record<string, unknown>[]).map(v => [v.id, v.past, v.route])).toEqual([
      ['v1', true, 'https://www.google.com/maps/dir/?api=1&origin=45.9%2C6.13&destination=45.89%2C6.12'],
      ['v2', false, 'https://www.google.com/maps/dir/?api=1&origin=45.9%2C6.13&destination=45.85%2C6.17'],
      ['v3', false, null],
    ]);
    // The day's round goes through what is still to come, from the stage and back to it.
    expect(answer.data.dayRoute).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=45.9%2C6.13&destination=45.9%2C6.13&waypoints=45.85%2C6.17',
    );
    expect((answer.data.nextStage as { route: string }).route).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=45.9%2C6.13&destination=Chamonix',
    );
    expect(answer.data.weatherMissing).toBe('WeatherNotConfigured');

    const none = await COMPOSED_BY_NAME.get('what_to_do_now')!.compose(
      {},
      async () => ({ data: { items: [] } }),
      '2027-07-01',
    );
    expect(none).toMatchObject({ refusal: { error: 'NoTripUnderway', status: 404 } });
  });

  it('what to do now, for the person who booked: tonight’s lodging, the one reached tomorrow, the one left today, what is due, what is unread', async () => {
    const booking = (id: string, listingId: string, listingTitle: string, cancelled = false) => ({
      id,
      status: 'confirmed',
      cancelled,
      listingId,
      listingTitle,
    });
    const now = {
      trip: { id: 't1', name: 'Alpes', from: '2027-06-30', to: '2027-07-05' },
      today: '2027-07-02',
      localTime: '09:10',
      phase: 'during',
      leaving: { id: 's0', checkIn: '2027-06-30', place: { name: 'Lyon' }, booking: booking('b0', 'l0', 'Canut') },
      stage: {
        id: 's1',
        checkIn: '2027-07-02',
        place: { name: 'Annecy' },
        booking: booking('b1', 'l1', 'Chalet du lac'),
      },
      nextStage: {
        id: 's2',
        checkIn: '2027-07-03',
        place: { name: 'Chamonix' },
        booking: booking('b2', 'l2', 'Refuge'),
      },
      visits: [],
      weather: null,
      weatherMissing: 'WeatherNotConfigured',
      problems: [],
    };
    const asked: string[] = [];
    const ask: Ask = async (tool, args) => {
      asked.push(`${tool} ${JSON.stringify(args)}`);
      switch (tool) {
        case 'get_trip_now':
          return { data: now };
        case 'get_arrival_instructions':
          return args.bookingId === 'b1'
            ? {
                data: {
                  bookingId: 'b1',
                  arrivesAt: '2027-07-02T14:00:00.000Z',
                  timeZone: 'Europe/Paris',
                  instructions: 'Key box 1234',
                  localTips: 'Boulangerie Moret, rue Royale',
                  confirmable: false,
                  digest: 'd',
                },
              }
            : { refusal: { error: 'ArrivalInstructionsNotYet', message: 'not yet', status: 409 } };
        case 'get_accommodation_details':
          return { data: { id: 'l0', houseRules: { checkInFrom: '15:00', checkOutBefore: '10:30' } } };
        case 'get_booking_payment':
          return args.bookingId === 'b2'
            ? {
                data: {
                  bookingId: 'b2',
                  status: 'due',
                  amount: 42000,
                  currency: 'EUR',
                  dueBy: '2027-07-02T22:00:00.000Z',
                },
              }
            : { data: { bookingId: 'b1', status: 'paid', amount: 30000, currency: 'EUR' } };
        case 'get_my_conversations':
          return {
            data: {
              items: [
                { id: 'c1', listingId: 'l1', unread: 2 },
                { id: 'c2', listingId: 'l2', unread: 0 },
                { id: 'c9', listingId: 'elsewhere', unread: 5 },
              ],
            },
          };
        default:
          throw new Error(tool);
      }
    };
    const answer = await COMPOSED_BY_NAME.get('what_to_do_now')!.compose({ tripId: 't1' }, ask, '2027-07-02');
    if (!('data' in answer)) throw new Error('refused');
    expect(answer.data.stay).toEqual({
      bookingId: 'b1',
      listingTitle: 'Chalet du lac',
      arrivingToday: true,
      arrivesAt: '2027-07-02T14:00:00.000Z',
      timeZone: 'Europe/Paris',
      instructions: 'Key box 1234',
      localTips: 'Boulangerie Moret, rue Royale',
      confirmable: false,
      missing: null,
    });
    // Tomorrow's lodging is not readable yet: the rule that says so, and nothing else.
    expect(answer.data.nextStay).toEqual({
      bookingId: 'b2',
      listingTitle: 'Refuge',
      arrivingToday: false,
      missing: 'ArrivalInstructionsNotYet',
    });
    expect(answer.data.departure).toEqual({ bookingId: 'b0', listingTitle: 'Canut', leaveBefore: '10:30' });
    expect(answer.data.payments).toEqual([
      {
        bookingId: 'b2',
        listingTitle: 'Refuge',
        status: 'due',
        amount: 42000,
        currency: 'EUR',
        dueBy: '2027-07-02T22:00:00.000Z',
      },
    ]);
    expect(answer.data.messages).toEqual([
      { conversationId: 'c1', listingId: 'l1', listingTitle: 'Chalet du lac', unread: 2 },
    ]);
    expect(asked).toContain('get_accommodation_details {"listingId":"l0"}');
    // The lodging left today owes nothing more: its payment is not asked.
    expect(asked).not.toContain('get_booking_payment {"bookingId":"b0"}');

    // A member who booked nothing reads none of it; a cancelled booking is not a lodging.
    const member: Ask = async tool => {
      if (tool === 'get_trip_now')
        return {
          data: {
            ...now,
            leaving: null,
            nextStage: null,
            stage: { ...now.stage, booking: booking('b1', 'l1', 'Chalet du lac') },
          },
        };
      if (tool === 'get_my_conversations') return { data: { items: [] } };
      return { refusal: { error: 'NotYourBooking', message: 'no', status: 403 } };
    };
    const theirs = await COMPOSED_BY_NAME.get('what_to_do_now')!.compose({ tripId: 't1' }, member, '2027-07-02');
    if (!('data' in theirs)) throw new Error('refused');
    expect(theirs.data).toMatchObject({
      stay: { bookingId: 'b1', missing: 'NotYourBooking' },
      nextStay: null,
      departure: null,
      payments: [],
      messages: [],
    });
    const cancelled = await COMPOSED_BY_NAME.get('what_to_do_now')!.compose(
      { tripId: 't1' },
      async tool =>
        tool === 'get_trip_now'
          ? {
              data: {
                ...now,
                leaving: null,
                nextStage: null,
                stage: { ...now.stage, booking: booking('b1', 'l1', 'X', true) },
              },
            }
          : { refusal: { error: 'Unexpected', message: tool, status: 500 } },
      '2027-07-02',
    );
    if (!('data' in cancelled)) throw new Error('refused');
    expect(cancelled.data).toMatchObject({ stay: null, payments: [], messages: [] });
  });
  it('things to do today: the place given, else tonight’s stage of the trip under way, else the client’s rough place, else refused by name (ADR 233)', async () => {
    const today = COMPOSED_BY_NAME.get('show_things_to_do_today')!;
    const found = {
      place: { name: 'x', lat: 0, lng: 0 },
      from: '2027-07-01',
      to: '2027-07-01',
      days: [],
      events: [],
      sights: [],
    };
    const run = async (args: Record<string, unknown>, trips: Record<string, unknown>[], hints = {}) => {
      const asked: string[] = [];
      const ask: Ask = async (tool, input) => {
        asked.push(`${tool} ${JSON.stringify(input)}`);
        if (tool === 'get_my_trips') return { data: { items: trips } };
        if (tool === 'get_trip_now')
          return { data: { phase: 'during', stage: { id: 's1', place: { name: 'Annecy', lat: 45.9, lng: 6.13 } } } };
        return { data: found };
      };
      return { answer: await today.compose(args, ask, '2027-07-01', hints), asked };
    };
    const lyon = { location: { name: 'Lyon', lat: 45.76, lng: 4.84 } };
    const underWay = [
      { id: 't0', name: 'Passé', from: '2027-06-01', to: '2027-06-05' },
      { id: 't1', name: 'Alpes', from: '2027-06-30', to: '2027-07-03' },
    ];

    // The place the person gave comes first: no trip read, the client's hint unused.
    const given = await run({ lat: 43.3, lng: 5.37, place: 'Marseille', lang: 'en' }, underWay, lyon);
    expect(given.asked).toEqual([
      'search_activities {"lat":43.3,"lng":5.37,"place":"Marseille","from":"2027-07-01","to":"2027-07-01","lang":"en"}',
    ]);
    expect(given.answer).toEqual({ data: { around: { source: 'given', name: 'Marseille' }, ...found } });

    // Then tonight's stage of the trip under way.
    const stage = await run({}, underWay, lyon);
    expect(stage.asked).toEqual([
      'get_my_trips {}',
      'get_trip_now {"tripId":"t1"}',
      'search_activities {"lat":45.9,"lng":6.13,"place":"Annecy","from":"2027-07-01","to":"2027-07-01"}',
    ]);
    expect(stage.answer).toMatchObject({
      data: { around: { source: 'stage', name: 'Annecy', tripId: 't1', tripName: 'Alpes' } },
    });

    // A trip still to come is no place to be today: the client's rough place, then.
    const client = await run({}, [{ id: 't2', name: 'Plus tard', from: '2027-08-01', to: '2027-08-05' }], lyon);
    expect(client.asked).toEqual([
      'get_my_trips {}',
      'search_activities {"lat":45.76,"lng":4.84,"place":"Lyon","from":"2027-07-01","to":"2027-07-01"}',
    ]);
    expect(client.answer).toMatchObject({ data: { around: { source: 'client', name: 'Lyon' } } });

    // Nothing known: refused by name, for the assistant to ask where.
    const nowhere = await run({}, []);
    expect(nowhere.answer).toMatchObject({ refusal: { error: 'PlaceUnknown', status: 422 } });
    expect(nowhere.asked).toEqual(['get_my_trips {}']);
  });

  it('reads the client’s rough place from a call’s _meta, only when it is a point on Earth (ADR 233)', () => {
    expect(
      hintsOf({ 'openai/userLocation': { city: 'Mende', region: 'Occitanie', latitude: 44.52, longitude: '3.5' } }),
    ).toEqual({ location: { name: 'Mende', lat: 44.52, lng: 3.5 } });
    expect(hintsOf({ 'openai/userLocation': { city: 'Mende' } })).toEqual({});
    expect(hintsOf({ 'openai/userLocation': { latitude: 120, longitude: 3 } })).toEqual({});
    expect(hintsOf(undefined)).toEqual({});
    expect(hintsOf({ 'openai/userLocation': 'Mende' })).toEqual({});
  });
});
