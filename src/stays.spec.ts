import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { day, testApplication, TestApplication } from './testing';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('stays: changes of dates, holds, the dashboard, bulk changes and conditions', () => {
  let t: TestApplication;
  beforeAll(async () => {
    t = await testApplication({ holdTtlSeconds: 1 });
  });
  afterAll(() => t.stop());

  it("changes a confirmed booking's dates at today's terms and keeps every version (requests 19 and 25)", async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const other = await t.account();
    const id = await t.listing(host.token, { cancellationPolicy: 'moderate' });
    const booking = (await t.book(traveller.token, id, day(10), day(12))).body.id;
    await t.call('PUT', `/listings/${id}/discounts`, host.token, { weeklyPercent: 10, monthlyPercent: 10 });
    const change = (checkIn: number, checkOut: number, token = traveller.token) =>
      t.call('POST', `/bookings/${booking}/change-dates`, token, { checkIn: day(checkIn), checkOut: day(checkOut) });
    expect((await change(11, 18, host.token)).status).toBe(403);
    expect((await change(11, 18, other.token)).status).toBe(404);
    expect((await change(11, 18)).status).toBe(204);
    expect((await t.call('GET', `/bookings/${booking}`, traveller.token)).body).toMatchObject({
      checkIn: day(11),
      checkOut: day(18),
      total: 70000 - 7000 + 2000,
      cancellationPolicy: 'moderate',
    });
    expect((await t.quote(other.token, id, day(10), day(11))).status).toBe(201);
    expect((await t.list(`/bookings/${booking}/history`, host.token)).map(each => each.status)).toEqual([
      'confirmed',
      'changed',
    ]);
    const conditions = await t.list(`/bookings/${booking}/conditions`, host.token);
    expect(conditions.map(each => [each.version, each.by, each.checkIn, each.total])).toEqual([
      [1, traveller.id, day(10), 22000],
      [2, traveller.id, day(11), 65000],
    ]);
    expect((await t.call('GET', `/bookings/${booking}/conditions`, other.token)).status).toBe(404);

    await t.book(other.token, id, day(20), day(22));
    expect((await change(19, 21)).status).toBe(409);
    await t.call('POST', `/bookings/${booking}/cancel`, traveller.token);
    expect((await change(11, 13)).status).toBe(409);
  });

  it('holds nights for everyone but its traveller, until released, used or expired (request 20)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const other = await t.account();
    const id = await t.listing(host.token, { city: 'Vannes' });
    const earlier = (await t.quote(other.token, id, day(5), day(6))).body.id;
    const hold = (token: string, checkIn: number, checkOut: number) =>
      t.call('POST', '/holds', token, { listingId: id, checkIn: day(checkIn), checkOut: day(checkOut), guests: 1 });
    const held = (await hold(traveller.token, 5, 7)).body.id;
    expect((await hold(other.token, 6, 8)).status).toBe(409);
    expect((await t.quote(other.token, id, day(6), day(7))).status).toBe(409);
    expect((await t.call('POST', '/bookings', other.token, { quoteId: earlier })).status).toBe(409);
    expect((await t.call('POST', `/listings/${id}/block`, host.token, { from: day(5), to: day(6) })).status).toBe(409);
    expect((await t.list(`/listings?city=Vannes&checkIn=${day(5)}&checkOut=${day(6)}`, traveller.token)).length).toBe(
      0,
    );
    expect((await t.call('POST', `/holds/${held}/release`, other.token)).status).toBe(404);
    expect((await t.call('POST', `/holds/${held}/release`, traveller.token)).status).toBe(204);
    expect((await t.call('POST', `/holds/${held}/release`, traveller.token)).status).toBe(409);
    expect(await t.list('/holds/mine', traveller.token)).toEqual([]);

    for (const checkIn of [10, 12, 14]) await hold(traveller.token, checkIn, checkIn + 1);
    expect((await hold(traveller.token, 16, 17)).status).toBe(409);
    expect((await t.book(traveller.token, id, day(10), day(11))).status).toBe(201);
    expect((await t.list('/holds/mine', traveller.token)).map(each => each.checkIn)).toEqual([day(14), day(12)]);
    await pause(1200);
    expect(await t.list('/holds/mine', traveller.token)).toEqual([]);
    expect((await t.quote(other.token, id, day(12), day(13))).status).toBe(201);
  });

  it("shows a host's bookings over a range and each listing's occupancy (request 21)", async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const first = await t.listing(host.token);
    const second = await t.listing(host.token, {}, false);
    await t.call('POST', `/listings/${first}/block`, host.token, { from: day(13), to: day(14) });
    const booking = (await t.book(traveller.token, first, day(10), day(12))).body.id;
    expect((await t.list(`/hosts/me/bookings?from=${day(11)}&to=${day(12)}`, host.token)).map(each => each.id)).toEqual(
      [booking],
    );
    expect(await t.list(`/hosts/me/bookings?from=${day(12)}&to=${day(13)}`, host.token)).toEqual([]);
    expect((await t.call('GET', `/hosts/me/bookings?from=${day(12)}&to=${day(13)}`, traveller.token)).status).toBe(403);
    expect((await t.call('GET', `/hosts/me/occupancy?from=${day(12)}`, host.token)).status).toBe(400);
    expect(await t.list(`/hosts/me/occupancy?from=${day(10)}&to=${day(14)}`, host.token)).toEqual(
      [
        { listingId: first, availableNights: 3, bookedNights: 2, occupancy: 66 },
        { listingId: second, availableNights: 4, bookedNights: 0, occupancy: 0 },
      ].sort((a, b) => (a.listingId < b.listingId ? -1 : 1)),
    );
  });

  it('blocks and prices several listings at once, all or nothing (request 22)', async () => {
    const host = await t.account(['host']);
    const other = await t.account(['host']);
    const traveller = await t.account();
    const mine = await t.listing(host.token);
    const booked = await t.listing(host.token);
    const theirs = await t.listing(other.token);
    await t.book(traveller.token, booked, day(21), day(22));
    const bulk = (listingIds: string[]) =>
      t.call('POST', '/hosts/me/block', host.token, { listingIds, from: day(20), to: day(23) });
    expect((await bulk([mine, theirs])).status).toBe(403);
    expect((await bulk([mine, 'nothing'])).status).toBe(404);
    expect((await bulk([mine, booked])).status).toBe(409);
    expect((await bulk([])).status).toBe(409);
    const available = async () =>
      (await t.list(`/listings/${mine}/calendar?from=${day(20)}&to=${day(23)}`)).map(each => each.available);
    expect(await available()).toEqual([true, true, true]);
    expect((await bulk([mine, mine])).status).toBe(204);
    expect(await available()).toEqual([false, false, false]);
    const season = (listingIds: string[]) =>
      t.call('POST', '/hosts/me/seasonal-prices', host.token, {
        listingIds,
        from: day(30),
        to: day(31),
        nightlyPrice: 500,
      });
    expect((await season([booked, theirs])).status).toBe(403);
    expect((await t.list(`/listings/${booked}/prices?from=${day(30)}&to=${day(31)}`))[0].nightlyPrice).toBe(10000);
    expect((await season([booked, mine])).status).toBe(204);
    expect((await t.list(`/listings/${booked}/prices?from=${day(30)}&to=${day(31)}`))[0].nightlyPrice).toBe(500);
  });

  it("lists a traveller's quotes, the most recent first, with whether each is still valid (request 25)", async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const id = await t.listing(host.token);
    const older = (await t.quote(traveller.token, id, day(10), day(11))).body.id;
    await pause(5);
    const newer = (await t.quote(traveller.token, id, day(12), day(13))).body.id;
    await t.call('POST', '/bookings', traveller.token, { quoteId: newer });
    expect((await t.list('/quotes/mine', traveller.token)).map(each => [each.id, each.valid])).toEqual([
      [newer, true],
      [older, true],
    ]);
    expect(await t.list('/quotes/mine', host.token)).toEqual([]);
  });

  it('gives a booking made before its conditions were kept its own as a first version (request 25)', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-conditions-'));
    const path = join(directory, 'openstay.sqlite');
    try {
      const before = await testApplication({ databasePath: path });
      const host = await before.account(['host']);
      const traveller = await before.account();
      const id = await before.listing(host.token);
      const booking = (await before.book(traveller.token, id, day(10), day(12))).body.id;
      await before.stop();
      // The file as a version before request 25 left it: the booking, and no conditions.
      const file = new DatabaseSync(path);
      file.exec('DELETE FROM booking_conditions');
      file.close();

      const after = await testApplication({ databasePath: path });
      try {
        const conditions = await after.list(`/bookings/${booking}/conditions`, traveller.token);
        const made = (await after.call('GET', `/bookings/${booking}`, traveller.token)).body;
        expect(conditions).toEqual([
          expect.objectContaining({
            version: 1,
            since: made.createdAt,
            by: traveller.id,
            checkIn: day(10),
            checkOut: day(12),
            total: made.total,
            lines: made.lines,
          }),
        ]);
      } finally {
        await after.stop();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
