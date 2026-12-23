import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
/**
 * A stage moved in one call over HTTP (ADR 228, storm reschedule-a-stage): the preview answers what the move does with nothing
 * changed, the move does it in one operation, the same move asked again changes nothing, a refusal moves nothing and is named, and the
 * nights no stage holds say how they could be held.
 */
let app: FastifyApplication;
let api: string;

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; error?: string; result?: Record<string, unknown> & { id: string } }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string; result?: Record<string, unknown> & { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Trip = {
  stages: { id: string; place: { name: string }; checkIn: string; checkOut: string }[];
  visits: { title: string; day: string }[];
};
const read = async (tripId: string, token: string) =>
  (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as Trip;

describe('Trips: rescheduling a stage', () => {
  it('previews the move with nothing changed, moves it whole in one operation, and asked again changes nothing', async () => {
    const token = await account(`move-${Date.now()}@example.com`);
    const stranger = await account(`move-stranger-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Provence',
        from: after(10),
        to: after(20),
        stages: [
          { place: { name: 'Avignon' }, checkIn: after(10), checkOut: after(13) },
          { place: { name: 'Aix' }, checkIn: after(13), checkOut: after(16) },
          { place: { name: 'Nice' }, checkIn: after(16), checkOut: after(19) },
        ],
      },
      token,
    );
    const tripId = created.result!.id;
    await command('POST', `/trips/${tripId}/visits`, { visits: [{ title: 'Cours Mirabeau', day: after(14) }] }, token);
    const before = await read(tripId, token);
    const aix = before.stages[1].id;
    const path = `/trips/${tripId}/stages/${aix}/reschedule`;
    const move = { checkIn: after(14), following: 'shift' };

    expect((await request('GET', `${path}/preview?checkIn=${after(14)}`)).status).toBe(401);
    expect((await request('GET', `${path}/preview?checkIn=${after(14)}`, undefined, stranger)).status).toBe(403);
    const previewed = await request('GET', `${path}/preview?checkIn=${after(14)}&following=shift`, undefined, token);
    expect(previewed.status).toBe(200);
    const preview = (await previewed.json()) as {
      possible: boolean;
      stages: { id: string; checkIn: string; checkOut: string }[];
      visitsMoved: { title: string; after: string }[];
    };
    expect(preview.possible).toBe(true);
    expect(preview.visitsMoved).toEqual([expect.objectContaining({ title: 'Cours Mirabeau', after: after(15) })]);
    expect(await read(tripId, token)).toEqual(before);

    const moved = await command('POST', path, move, token);
    expect(moved.status).toBe('SUCCESS');
    const now = await read(tripId, token);
    expect(now.stages.map(s => [s.id, s.checkIn, s.checkOut])).toEqual(
      preview.stages.map(s => [s.id, s.checkIn, s.checkOut]),
    );
    expect(now.stages.map(s => [s.place.name, s.checkIn, s.checkOut])).toEqual([
      ['Avignon', after(10), after(13)],
      ['Aix', after(14), after(17)],
      ['Nice', after(17), after(20)],
    ]);
    expect(now.visits[0].day).toBe(after(15));

    const again = await command('POST', path, move, token);
    expect(again.status).toBe('SUCCESS');
    expect(again.result!.stagesMoved).toEqual([]);
    expect(await read(tripId, token)).toEqual(now);
  });

  it('refuses a move onto another stage by name and moves nothing; the preview names the same rule', async () => {
    const token = await account(`move-refused-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Two stops',
        from: after(10),
        to: after(16),
        stages: [
          { place: { name: 'Arles' }, checkIn: after(10), checkOut: after(12) },
          { place: { name: 'Nîmes' }, checkIn: after(12), checkOut: after(14) },
        ],
      },
      token,
    );
    const tripId = created.result!.id;
    const before = await read(tripId, token);
    const path = `/trips/${tripId}/stages/${before.stages[0].id}/reschedule`;
    const preview = (await (await request('GET', `${path}/preview?checkIn=${after(11)}`, undefined, token)).json()) as {
      possible: boolean;
      error: string;
    };
    expect(preview).toMatchObject({ possible: false, error: 'StagesOverlap' });
    const refused = await command('POST', path, { checkIn: after(11) }, token);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'StagesOverlap' });
    expect(await read(tripId, token)).toEqual(before);
    // A strategy the trip does not know is the trip's to refuse, behind the 202.
    expect(await command('POST', path, { checkIn: after(11), following: 'squeeze' }, token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidStage',
    });

    // The nights no stage holds say how to hold them, each as a call.
    const problems = (
      (await (await request('GET', `/trips/${tripId}/now`, undefined, token)).json()) as {
        problems: { kind: string; fixes?: { kind: string; operation: string; arguments: Record<string, unknown> }[] }[];
      }
    ).problems;
    const nights = problems.find(p => p.kind === 'nightsWithoutStage')!;
    expect(nights.fixes!.map(fix => [fix.kind, fix.operation])).toEqual([
      ['extendStageBefore', 'RescheduleStage'],
      ['addStage', 'AddStage'],
      ['shortenTrip', 'ChangeTrip'],
    ]);
    expect(nights.fixes![0].arguments).toEqual({
      stageId: before.stages[1].id,
      checkIn: after(12),
      checkOut: after(16),
      following: 'keep',
    });
  });
});
