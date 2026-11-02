import { day, Json, testApplication, TestApplication } from './testing';

describe("an account's data, and closing it", () => {
  let t: TestApplication;
  beforeAll(async () => {
    t = await testApplication();
  });
  afterAll(() => t.stop());

  it("exports a traveller's own data, and nobody else's (request 49)", async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const other = await t.account();
    const listingId = await t.listing(host.token);
    const booking = String((await t.book(traveller.token, listingId, day(10), day(12))).body.id);
    const others = String((await t.book(other.token, listingId, day(20), day(21))).body.id);
    const quote = String((await t.quote(traveller.token, listingId, day(30), day(31))).body.id);
    await t.call('POST', `/listings/${listingId}/favourite`, traveller.token);
    expect((await t.call('GET', '/accounts/me/export')).status).toBe(401);
    const exported = (await t.call('GET', '/accounts/me/export', traveller.token)).body;
    expect(exported.account).toMatchObject({ id: traveller.id, email: traveller.email });
    expect((exported.bookings as Json[]).map(each => [each.id, (each.history as Json[]).length])).toEqual([
      [booking, 1],
    ]);
    expect((exported.quotes as Json[]).map(each => each.id)).toContain(quote);
    expect((exported.favourites as Json[]).map(each => each.listingId)).toEqual([listingId]);
    const text = JSON.stringify(exported);
    expect(text).not.toContain('password');
    expect(text).not.toContain(others);
    expect(text).not.toContain(other.email);
  });

  it('refuses to close with a stay to come, and erases the account otherwise, keeping its bookings (request 50)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const listingId = await t.listing(host.token, { city: 'Quimper' });
    const booking = String((await t.book(traveller.token, listingId, day(10), day(12))).body.id);
    expect((await t.call('POST', '/accounts/me/close', traveller.token)).status).toBe(409);
    expect((await t.call('POST', '/accounts/me/close', host.token)).status).toBe(409);
    expect((await t.call('POST', `/bookings/${booking}/cancel`, traveller.token)).status).toBe(204);
    await t.call('POST', `/listings/${listingId}/favourite`, traveller.token);

    expect((await t.call('POST', '/accounts/me/close', traveller.token)).status).toBe(204);
    expect((await t.call('GET', '/accounts/me', traveller.token)).status).toBe(401);
    const login = await t.call('POST', '/accounts/login', undefined, { email: traveller.email, password: 'password1' });
    expect(login.status).toBe(401);
    const read = (await t.call('GET', `/bookings/${booking}`, host.token)).body;
    expect(read).toMatchObject({ id: booking, status: 'cancelled', contact: null });
    expect(JSON.stringify(read)).not.toContain(traveller.email);
    const again = await t.call('POST', '/accounts', undefined, {
      email: traveller.email,
      password: 'password1',
      roles: ['traveller'],
    });
    expect(again.status).toBe(201);

    expect((await t.call('POST', '/accounts/me/close', host.token)).status).toBe(204);
    expect(await t.list('/listings?city=Quimper')).toEqual([]);
  });
});
