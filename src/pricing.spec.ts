import { addDays, today, weekday, WEEKDAYS } from './dates';
import { priceLines } from './stays';
import { day, Json, testApplication, TestApplication } from './testing';

describe('prices and the terms of a stay', () => {
  let t: TestApplication;
  beforeAll(async () => {
    t = await testApplication();
  });
  afterAll(() => t.stop());

  it('takes the weekly discount from 7 nights, the monthly one from 28, on the nights only (request 16)', () => {
    const listing = { cleaning_fee: 2000, tourist_tax: 100, weekly_percent: 10, monthly_percent: 20 };
    const nights = (count: number, price = 10000) => Array.from({ length: count }, () => ({ nightlyPrice: price }));
    const discount = (lines: { amount: number }[]) => lines.filter(line => line.amount < 0).map(line => line.amount);
    expect(discount(priceLines(listing, nights(6), 1))).toEqual([]);
    expect(discount(priceLines(listing, nights(7), 1))).toEqual([-7000]);
    expect(discount(priceLines(listing, nights(27), 1))).toEqual([-27000]);
    expect(discount(priceLines(listing, nights(28), 1))).toEqual([-56000]);
    expect(discount(priceLines(listing, nights(7, 10001), 1))).toEqual([-7000]);
    expect(discount(priceLines({ ...listing, weekly_percent: 0 }, nights(7), 1))).toEqual([]);
  });

  it('prices each night by its season, the latest over the earlier, and clears a range (request 15)', async () => {
    const host = await t.account(['host']);
    const other = await t.account(['host']);
    const traveller = await t.account();
    const id = await t.listing(host.token);
    const season = (from: number, to: number, nightlyPrice: number, token = host.token) =>
      t.call('POST', `/listings/${id}/seasonal-prices`, token, { from: day(from), to: day(to), nightlyPrice });
    expect((await season(10, 12, 20000)).status).toBe(204);
    expect((await season(11, 13, 15000)).status).toBe(204);
    expect((await season(11, 13, 99)).status).toBe(409);
    expect((await season(11, 13, 500, other.token)).status).toBe(403);
    const prices = async () =>
      (await t.list(`/listings/${id}/prices?from=${day(9)}&to=${day(14)}`)).map(each => each.nightlyPrice);
    expect(await prices()).toEqual([10000, 20000, 15000, 15000, 10000]);
    const quote = (await t.quote(traveller.token, id, day(9), day(12))).body.id;
    expect((await t.call('GET', `/quotes/${quote}`, traveller.token)).body.total).toBe(10000 + 20000 + 15000 + 2000);
    await t.call('POST', `/listings/${id}/seasonal-prices/clear`, host.token, { from: day(11), to: day(12) });
    expect(await prices()).toEqual([10000, 20000, 10000, 15000, 10000]);
    expect((await t.call('GET', `/listings/${id}/prices?from=${day(9)}`)).status).toBe(400);
  });

  it('sets discounts, refusing a percentage out of range (request 16)', async () => {
    const host = await t.account(['host']);
    const id = await t.listing(host.token);
    expect((await t.call('GET', `/listings/${id}`)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
    const set = (weeklyPercent: number, monthlyPercent: number) =>
      t.call('PUT', `/listings/${id}/discounts`, host.token, { weeklyPercent, monthlyPercent });
    expect((await set(51, 0)).status).toBe(409);
    expect((await set(5, 50)).status).toBe(204);
    expect((await t.call('GET', `/listings/${id}`)).body.discounts).toEqual({ weeklyPercent: 5, monthlyPercent: 50 });
  });

  it('keeps quotes and searches inside the booking window (request 17)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const id = await t.listing(host.token, { city: 'Dijon' });
    expect((await t.quote(traveller.token, id, day(366), day(367))).status).toBe(409);
    expect(
      (await t.call('PUT', `/listings/${id}/booking-window`, host.token, { minNoticeDays: 2, maxAdvanceDays: 10 }))
        .status,
    ).toBe(204);
    expect((await t.call('GET', `/listings/${id}`)).body.bookingWindow).toEqual({
      minNoticeDays: 2,
      maxAdvanceDays: 10,
    });
    expect((await t.quote(traveller.token, id, day(1), day(2))).status).toBe(409);
    expect((await t.quote(traveller.token, id, day(2), day(3))).status).toBe(201);
    expect((await t.quote(traveller.token, id, day(11), day(12))).status).toBe(409);
    const found = async (from: number) =>
      (await t.list(`/listings?city=Dijon&checkIn=${day(from)}&checkOut=${day(from + 1)}`)).length;
    expect([await found(1), await found(5), await found(11)]).toEqual([0, 1, 0]);
    for (const [minNoticeDays, maxAdvanceDays] of [
      [31, 100],
      [-1, 100],
      [0, 0],
      [0, 731],
    ])
      expect(
        (await t.call('PUT', `/listings/${id}/booking-window`, host.token, { minNoticeDays, maxAdvanceDays })).status,
      ).toBe(409);
  });

  it('keeps quotes and searches to the arrival and departure days (request 18)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const id = await t.listing(host.token, { city: 'Metz' });
    const checkIn = addDays(today(), 7 + ((5 - weekday(addDays(today(), 7)) + 7) % 7)); // a Saturday
    expect(WEEKDAYS[weekday(checkIn)]).toBe('saturday');
    const days = (body: Json) => t.call('PUT', `/listings/${id}/arrival-days`, host.token, body);
    expect((await days({ checkInDays: ['saturday'], checkOutDays: [] })).status).toBe(409);
    expect((await days({ checkInDays: ['caturday'], checkOutDays: ['monday'] })).status).toBe(409);
    expect((await days({ checkInDays: ['sunday', 'saturday'], checkOutDays: ['saturday'] })).status).toBe(204);
    expect((await t.call('GET', `/listings/${id}`)).body.arrivalDays).toEqual({
      checkInDays: ['saturday', 'sunday'],
      checkOutDays: ['saturday'],
    });
    expect((await t.quote(traveller.token, id, checkIn, addDays(checkIn, 7))).status).toBe(201);
    expect((await t.quote(traveller.token, id, checkIn, addDays(checkIn, 6))).status).toBe(409);
    expect((await t.quote(traveller.token, id, addDays(checkIn, 2), addDays(checkIn, 7))).status).toBe(409);
    const found = async (from: string, to: string) =>
      (await t.list(`/listings?city=Metz&checkIn=${from}&checkOut=${to}`)).length;
    expect(await found(checkIn, addDays(checkIn, 7))).toBe(1);
    expect(await found(checkIn, addDays(checkIn, 5))).toBe(0);
  });
});
