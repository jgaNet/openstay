import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Trips over HTTP (ADR 179, storm trips): a planned trip kept in one go, shared by its invitation, visits added by any member, a booking
 * made for a stage's dates attached by itself, a stage that follows its booking's change of dates and cancellation without erasing
 * anything, and each member's calendar link, which stops answering once they leave.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  // No source of events here, whatever the environment says: the stage's events are TourismNotConfigured (ADR 189).
  app = await createApplication({ dataTourismeApiKey: '', dataTourismeFilesUrl: '' });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string; ids?: string[] } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  expect((await settled(((await accepted.json()) as { operationId: string }).operationId)).status).toBe('SUCCESS');
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { id: me.id, token };
}

type TripView = {
  id: string;
  from: string;
  to: string;
  invitation: string;
  members: { accountId: string; owner: boolean }[];
  stages: {
    id: string;
    checkIn: string;
    checkOut: string;
    booking: { id: string; status: string | null; cancelled: boolean; listingTitle: string | null } | null;
    bookedElsewhere: { name: string | null; address: string | null; reference: string | null } | null;
  }[];
  visits: {
    id: string;
    title: string;
    kind: string;
    day: string;
    reservation: string;
    reservationRef: string | null;
    addedBy: string;
    reminder?: number | null;
  }[];
};

const tripOf = async (id: string, token: string) => {
  const response = await request('GET', `/trips/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as TripView };
};

async function eventually<T>(read: () => Promise<T>, until: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const value = await read();
    if (until(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return read();
}

describe('Trips', () => {
  it('keeps a planned trip, shares it with the group, and follows its booking and calendar', async () => {
    const owner = await account('trips-owner@example.com', ['traveller']);
    const friend = await account('trips-friend@example.com', ['traveller']);
    const stranger = await account('trips-stranger@example.com', ['traveller']);
    const host = await account('trips-host@example.com', ['host']);

    // A planned trip kept in one go: its days are its stages'.
    expect((await request('POST', '/trips', { name: 'Atlantic' })).status).toBe(401);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Atlantic coast',
        stages: [
          { place: { name: 'La Rochelle', lat: 46.16, lng: -1.15 }, checkIn: '2027-05-02', checkOut: '2027-05-04' },
          { place: { name: 'Île de Ré' }, checkIn: '2027-05-04', checkOut: '2027-05-06' },
        ],
      },
      owner.token,
    );
    expect(created.status).toBe('SUCCESS');
    const tripId = created.result!.id;
    const trip = await tripOf(tripId, owner.token);
    expect(trip).toMatchObject({ status: 200, body: { id: tripId, from: '2027-05-02', to: '2027-05-06' } });
    expect(trip.body.stages.map(s => s.checkIn)).toEqual(['2027-05-02', '2027-05-04']);
    expect((await tripOf(tripId, stranger.token)).status).toBe(403);

    // Refusals are named (API-BODY-SHAPE: the shape at the transport, the values in the trip).
    expect((await request('POST', '/trips', { name: 3 }, owner.token)).status).toBe(400);
    expect(
      (await command('POST', '/trips', { name: 'Too long', from: '2027-05-01', to: '2027-08-01' }, owner.token)).error,
    ).toBe('TripTooLong');

    // The invitation: what it is to, then joining it; a member adds visits.
    const invitation = trip.body.invitation;
    expect(await (await request('GET', `/trip-invitations/${invitation}`)).json()).toEqual({
      id: tripId,
      name: 'Atlantic coast',
      from: '2027-05-02',
      to: '2027-05-06',
      members: 1,
    });
    expect((await request('POST', `/trip-invitations/${invitation}/join`)).status).toBe(401);
    const joined = await request('POST', `/trip-invitations/${invitation}/join`, undefined, friend.token);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({ id: tripId });

    const visits = await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          {
            title: 'Phare des Baleines',
            kind: 'culture',
            day: '2027-05-05',
            time: '10:00',
            duration: 90,
            place: { name: 'Saint-Clément' },
          },
          { title: 'Old port', day: '2027-05-02', note: 'At sunset' },
        ],
      },
      friend.token,
    );
    expect(visits.status).toBe('SUCCESS');
    expect(visits.result!.ids).toHaveLength(2);
    expect(
      (
        await command(
          'POST',
          `/trips/${tripId}/visits`,
          { visits: [{ title: 'Late', day: '2027-05-09' }] },
          friend.token,
        )
      ).error,
    ).toBe('VisitOutsideTrip');
    expect(
      (
        await command(
          'POST',
          `/trips/${tripId}/visits`,
          { visits: [{ title: 'Me', day: '2027-05-03' }] },
          stranger.token,
        )
      ).error,
    ).toBe('NotATripMember');
    // Each visit keeps its kind; one given none is "other".
    expect((await tripOf(tripId, owner.token)).body.visits.map(v => [v.title, v.kind, v.addedBy])).toEqual([
      ['Old port', 'other', friend.id],
      ['Phare des Baleines', 'culture', friend.id],
    ]);

    // A member says a visit is booked, with its reference, and that a stage's nights were booked elsewhere.
    const [phare] = visits.result!.ids as string[];
    const changed = await command(
      'PATCH',
      `/trips/${tripId}/visits/${phare}`,
      { reservation: 'booked', reservationRef: 'PH-12' },
      friend.token,
    );
    expect(changed.status).toBe('SUCCESS');
    expect(
      (await command('PATCH', `/trips/${tripId}/visits/${phare}`, { reservation: 'soon' }, friend.token)).error,
    ).toBe('InvalidVisit');
    const ile = trip.body.stages[1].id;
    expect(
      (
        await command(
          'PATCH',
          `/trips/${tripId}/stages/${ile}`,
          { bookedElsewhere: { name: 'Camping des Dunes', reference: 'CD-3' } },
          friend.token,
        )
      ).status,
    ).toBe('SUCCESS');
    const marked = (await tripOf(tripId, owner.token)).body;
    expect(marked.visits.map(v => [v.title, v.reservation, v.reservationRef])).toEqual([
      ['Old port', 'none', null],
      ['Phare des Baleines', 'booked', 'PH-12'],
    ]);
    expect(marked.stages.map(s => s.bookedElsewhere)).toEqual([
      null,
      { name: 'Camping des Dunes', address: null, reference: 'CD-3' },
    ]);

    // Only the owner renews the invitation; the old one then answers nothing.
    expect((await request('POST', `/trips/${tripId}/invitation/renew`, undefined, friend.token)).status).toBe(422);
    const renewed = await request('POST', `/trips/${tripId}/invitation/renew`, undefined, owner.token);
    expect(renewed.status).toBe(200);
    expect((await request('GET', `/trip-invitations/${invitation}`)).status).toBe(404);

    // A booking made for the first stage's dates attaches itself, under the id the booking answered.
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Harbour flat',
          city: 'La Rochelle',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-05-02', checkOut: '2027-05-04', guests: 2 },
        owner.token,
      )
    ).result!.id;
    const booked = await command('POST', '/bookings', { quoteId }, owner.token);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id;
    const attached = await eventually(
      () => tripOf(tripId, friend.token),
      t => t.body.stages[0].booking !== null,
    );
    expect(attached.body.stages[0].booking).toMatchObject({
      id: bookingId,
      cancelled: false,
      listingTitle: 'Harbour flat',
    });

    // The friend's own calendar link reads the trip; once they leave, it reads nothing.
    const link = (await (await request('GET', `/trips/${tripId}/calendar-link`, undefined, friend.token)).json()) as {
      url: string;
    };
    // The address is whole (ADR 227): a calendar application opens it as it is.
    expect(link.url.startsWith(`${app.address}/${app.apiPrefix}/trip-calendars/`)).toBe(true);
    const calendar = await fetch(link.url);
    expect(calendar.status).toBe(200);
    expect(calendar.headers.get('content-type')).toContain('text/calendar');
    const ics = await calendar.text();
    expect(ics).toContain('SUMMARY:La Rochelle');
    expect(ics).toContain('DTSTART:20270505T100000');
    expect(ics).toContain('SUMMARY:Old port');

    // A reminder is the member's own (the storm visit-reminders): the friend's 30 minutes is an alarm in their calendar only, and
    // the trip read by each says their own; another delay is refused, by its name.
    expect(
      (await command('PUT', `/trips/${tripId}/visits/${phare}/reminder`, { minutes: 45 }, friend.token)).error,
    ).toBe('InvalidReminder');
    expect(
      (await command('PUT', `/trips/${tripId}/visits/${phare}/reminder`, { minutes: 30 }, friend.token)).status,
    ).toBe('SUCCESS');
    const reminded = (await tripOf(tripId, friend.token)).body.visits.find(v => v.id === phare) as {
      reminder: unknown;
    };
    expect(reminded.reminder).toBe(30);
    const ownersView = (await tripOf(tripId, owner.token)).body.visits.find(v => v.id === phare) as {
      reminder: unknown;
    };
    expect(ownersView.reminder).toBeNull();
    expect(await (await fetch(link.url)).text()).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\n');
    expect(await (await fetch(link.url)).text()).toContain('TRIGGER:-PT30M');
    const ownersLink = (await (
      await request('GET', `/trips/${tripId}/calendar-link`, undefined, owner.token)
    ).json()) as {
      url: string;
    };
    expect(await (await fetch(ownersLink.url)).text()).not.toContain('VALARM');

    // The booking is cancelled: the stage stays, marked so, with the visits.
    expect((await command('POST', `/bookings/${bookingId}/cancel`, {}, owner.token)).status).toBe('SUCCESS');
    const cancelled = await eventually(
      () => tripOf(tripId, owner.token),
      t => t.body.stages[0].booking?.cancelled === true,
    );
    expect(cancelled.body.stages).toHaveLength(2);
    expect(cancelled.body.stages[0].booking).toMatchObject({ id: bookingId, cancelled: true });
    expect(cancelled.body.visits).toHaveLength(2);

    expect((await command('POST', `/trips/${tripId}/leave`, undefined, owner.token)).error).toBe('OwnerCannotLeave');
    expect((await command('POST', `/trips/${tripId}/leave`, undefined, friend.token)).status).toBe('SUCCESS');
    expect((await fetch(link.url)).status).toBe(404);
    expect((await (await request('GET', '/trips/mine', undefined, friend.token)).json()) as unknown[]).toEqual([]);
    expect((await (await request('GET', '/trips/mine', undefined, owner.token)).json()) as unknown[]).toEqual([
      expect.objectContaining({ id: tripId, stages: 2, visits: 2, members: 1 }),
    ]);

    expect((await command('DELETE', `/trips/${tripId}`, undefined, owner.token)).status).toBe('SUCCESS');
    expect((await tripOf(tripId, owner.token)).status).toBe(404);
  });

  it('moves a stage with its booking when the booking changes dates', async () => {
    const traveller = await account('trips-mover@example.com', ['traveller']);
    const host = await account('trips-mover-host@example.com', ['host']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Mountain hut',
          city: 'Annecy',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const tripId = (
      await command(
        'POST',
        '/trips',
        { name: 'Alps', stages: [{ place: { name: 'Annecy' }, checkIn: '2027-06-10', checkOut: '2027-06-12' }] },
        traveller.token,
      )
    ).result!.id;
    const stageId = (await tripOf(tripId, traveller.token)).body.stages[0].id;

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-06-10', checkOut: '2027-06-12', guests: 1 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
    await eventually(
      () => tripOf(tripId, traveller.token),
      t => t.body.stages[0].booking?.id === bookingId,
    );

    // Detached then attached by hand, by its traveller, to the stage of its dates.
    expect(
      (await command('POST', `/trips/${tripId}/stages/${stageId}/detach-booking`, undefined, traveller.token)).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/trips/${tripId}/stages/${stageId}/attach-booking`, { bookingId }, traveller.token))
        .status,
    ).toBe('SUCCESS');

    const changed = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-06-11', checkOut: '2027-06-14' },
      traveller.token,
    );
    expect(changed.status).toBe('SUCCESS');
    const moved = await eventually(
      () => tripOf(tripId, traveller.token),
      t => t.body.stages[0].checkIn === '2027-06-11',
    );
    expect(moved.body).toMatchObject({
      to: '2027-06-14',
      stages: [{ id: stageId, checkIn: '2027-06-11', checkOut: '2027-06-14' }],
    });
  });

  it('refuses the events of a stage when no source of events is configured', async () => {
    const owner = await account(`trips-events-${Date.now()}@example.com`, ['traveller']);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Nantes',
        from: '2027-05-01',
        to: '2027-05-03',
        stages: [
          { place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: '2027-05-01', checkOut: '2027-05-03' },
        ],
      },
      owner.token,
    );
    const stageId = (await tripOf(created.result!.id, owner.token)).body.stages[0].id;
    const refused = await request(
      'GET',
      `/trips/${created.result!.id}/stages/${stageId}/events`,
      undefined,
      owner.token,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: 'TourismNotConfigured' });
  });
});
