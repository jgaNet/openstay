import { day, Json, testApplication, TestApplication } from './testing';

describe('organisations and their members', () => {
  let t: TestApplication;
  beforeAll(async () => {
    t = await testApplication();
  });
  afterAll(() => t.stop());

  it('holds the listings its owner moves into it, once (request 23)', async () => {
    const owner = await t.account(['host']);
    const other = await t.account(['host']);
    const traveller = await t.account();
    expect((await t.call('POST', '/organisations', traveller.token, { name: 'Co' })).status).toBe(403);
    expect((await t.call('POST', '/organisations', owner.token, { name: ' ' })).status).toBe(409);
    const organisation = String((await t.call('POST', '/organisations', owner.token, { name: 'Co' })).body.id);
    const second = String((await t.call('POST', '/organisations', owner.token, { name: 'Co 2' })).body.id);
    const listing = await t.listing(owner.token);
    const theirs = await t.listing(other.token);
    const move = (id: string, organisationId: string, token = owner.token) =>
      t.call('POST', `/listings/${id}/move-to-organisation`, token, { organisationId });
    expect((await move(theirs, organisation)).status).toBe(403);
    expect((await move(theirs, organisation, other.token)).status).toBe(404);
    expect((await move(listing, organisation)).status).toBe(204);
    expect((await move(listing, second)).status).toBe(409);
    expect((await t.call('GET', `/listings/${listing}`)).body.organisationId).toBe(organisation);
    expect((await t.call('GET', `/organisations/${organisation}`, owner.token)).body).toEqual({
      id: organisation,
      name: 'Co',
      ownerId: owner.id,
      listingIds: [listing],
      members: [],
    });
    expect((await t.call('GET', `/organisations/${organisation}`, other.token)).status).toBe(404);
    expect((await t.list('/organisations/mine', owner.token)).map(each => each.id)).toEqual([second, organisation]);
  });

  it('lets a manager act as the host, a viewer read, and takes it back at once (request 24)', async () => {
    const owner = await t.account(['host']);
    const manager = await t.account(['host']);
    const viewer = await t.account();
    const traveller = await t.account();
    const organisation = String((await t.call('POST', '/organisations', owner.token, { name: 'Co' })).body.id);
    const draft = await t.listing(owner.token, {}, false);
    const published = await t.listing(owner.token);
    for (const id of [draft, published])
      await t.call('POST', `/listings/${id}/move-to-organisation`, owner.token, { organisationId: organisation });
    const add = (email: string, role: string, token = owner.token) =>
      t.call('POST', `/organisations/${organisation}/members`, token, { email, role });
    expect((await add(owner.email, 'manager')).status).toBe(409);
    expect((await add('nobody@test.example', 'manager')).status).toBe(409);
    expect((await add(viewer.email, 'owner')).status).toBe(409);
    expect((await add(manager.email.toUpperCase(), 'manager')).status).toBe(204);
    expect((await add(viewer.email, 'viewer')).status).toBe(204);
    expect((await add(traveller.email, 'viewer', manager.token)).status).toBe(403);

    expect((await t.call('POST', `/listings/${draft}/publish`, viewer.token)).status).toBe(403);
    expect((await t.call('POST', `/listings/${draft}/publish`, manager.token)).status).toBe(204);
    expect(
      (await t.call('PUT', `/listings/${published}/booking-mode`, manager.token, { mode: 'request' })).status,
    ).toBe(204);
    const booking = (await t.book(traveller.token, published, day(5), day(6))).body.id;
    expect((await t.call('POST', `/bookings/${booking}/accept`, viewer.token)).status).toBe(403);
    expect((await t.call('POST', `/bookings/${booking}/accept`, manager.token)).status).toBe(204);
    expect((await t.call('GET', `/bookings/${booking}`, viewer.token)).body.contact).toEqual({
      email: traveller.email,
    });
    expect((await t.list(`/bookings/${booking}/conditions`, viewer.token)).length).toBe(1);
    // A member quotes like any traveller, and their own routes stay their own.
    expect((await t.quote(manager.token, published, day(7), day(8))).status).toBe(403);
    expect((await t.quote(viewer.token, published, day(7), day(8))).status).toBe(201);
    expect(await t.list(`/hosts/me/occupancy?from=${day(5)}&to=${day(6)}`, manager.token)).toEqual([]);
    expect((await t.list('/listings/mine', viewer.token)).map(each => each.id).sort()).toEqual(
      [draft, published].sort(),
    );
    expect(
      ((await t.call('GET', `/organisations/${organisation}`, viewer.token)).body.members as Json[]).map(
        each => each.role,
      ),
    ).toEqual(['manager', 'viewer']);

    await add(manager.email, 'viewer');
    expect((await t.call('POST', `/bookings/${booking}/cancel`, manager.token)).status).toBe(403);
    expect(
      (await t.call('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, owner.token)).status,
    ).toBe(204);
    expect(
      (await t.call('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, owner.token)).status,
    ).toBe(404);
    expect((await t.call('GET', `/bookings/${booking}`, viewer.token)).status).toBe(404);
    expect((await t.call('GET', `/organisations/${organisation}`, viewer.token)).status).toBe(404);
    expect(await t.list('/listings/mine', viewer.token)).toEqual([]);
  });
});
