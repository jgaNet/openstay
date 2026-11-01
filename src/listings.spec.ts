import { day, testApplication, TestApplication } from './testing';

describe('listings: amenities, house rules, filters, favourites and the map', () => {
  let t: TestApplication;
  beforeAll(async () => {
    t = await testApplication();
  });
  afterAll(() => t.stop());

  it('declares amenities in the order of the list and house rules, defaults until then (request 11)', async () => {
    const host = await t.account(['host']);
    const other = await t.account(['host']);
    const id = await t.listing(host.token);
    expect((await t.call('GET', `/listings/${id}`)).body).toMatchObject({
      amenities: [],
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    });
    expect((await t.call('PUT', `/listings/${id}/amenities`, host.token, { amenities: ['pool', 'wifi'] })).status).toBe(
      204,
    );
    expect((await t.call('GET', `/listings/${id}`)).body.amenities).toEqual(['wifi', 'pool']);
    expect((await t.call('PUT', `/listings/${id}/amenities`, host.token, { amenities: ['sauna'] })).status).toBe(409);
    expect((await t.call('PUT', `/listings/${id}/amenities`, host.token, { amenities: ['pool', 'pool'] })).status).toBe(
      409,
    );
    expect((await t.call('PUT', `/listings/${id}/amenities`, other.token, { amenities: [] })).status).toBe(403);

    const rules = { pets: true, smoking: false, events: false, checkInFrom: '14:00', checkOutBefore: '12:00' };
    expect((await t.call('PUT', `/listings/${id}/house-rules`, host.token, { ...rules, pets: 'yes' })).status).toBe(
      400,
    );
    expect(
      (await t.call('PUT', `/listings/${id}/house-rules`, host.token, { ...rules, checkInFrom: '24:00' })).status,
    ).toBe(409);
    expect((await t.call('PUT', `/listings/${id}/house-rules`, host.token, rules)).status).toBe(204);

    const traveller = await t.account();
    const quoteId = (await t.quote(traveller.token, id, day(5), day(7))).body.id;
    await t.call('PUT', `/listings/${id}/house-rules`, host.token, { ...rules, pets: false });
    expect((await t.call('GET', `/quotes/${quoteId}`, traveller.token)).body.houseRules).toEqual(rules);
    const booking = await t.call('POST', '/bookings', traveller.token, { quoteId });
    expect((await t.call('GET', `/bookings/${booking.body.id}`, traveller.token)).body.houseRules).toEqual(rules);

    await t.call('POST', `/listings/${id}/archive`, host.token);
    expect((await t.call('PUT', `/listings/${id}/house-rules`, host.token, rules)).status).toBe(409);
  });

  it('filters a search by price, amenities and pets, and keeps the order (request 12)', async () => {
    const host = await t.account(['host']);
    const placed = async (nightlyPrice: number, amenities: string[], pets: boolean) => {
      const id = await t.listing(host.token, { city: 'Nantes', nightlyPrice });
      await t.call('PUT', `/listings/${id}/amenities`, host.token, { amenities });
      await t.call('PUT', `/listings/${id}/house-rules`, host.token, {
        pets,
        smoking: false,
        events: false,
        checkInFrom: '15:00',
        checkOutBefore: '11:00',
      });
      return id;
    };
    const a = await placed(8000, ['wifi', 'kitchen'], true);
    const b = await placed(6000, ['wifi'], false);
    const ids = async (query: string) => (await t.list(`/listings?city=Nantes${query}`)).map(each => each.id);
    expect(await ids('&maxPrice=7000')).toEqual([b]);
    expect(await ids('&amenities=wifi')).toEqual([b, a]);
    expect(await ids('&amenities=kitchen,wifi')).toEqual([a]);
    expect(await ids('&pets=true')).toEqual([a]);
    expect(await ids('&pets=false')).toEqual([b, a]);
    for (const query of ['&maxPrice=-1', '&maxPrice=cheap', '&amenities=sauna', '&pets=maybe'])
      expect((await t.call('GET', `/listings?city=Nantes${query}`)).status).toBe(400);
  });

  it('saves favourites, the most recently saved first, with their state (request 13)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const first = await t.listing(host.token);
    const second = await t.listing(host.token);
    const draft = await t.listing(host.token, {}, false);
    expect((await t.call('POST', `/listings/${first}/favourite`, traveller.token)).status).toBe(204);
    await new Promise(resolve => setTimeout(resolve, 5));
    await t.call('POST', `/listings/${second}/favourite`, traveller.token);
    await t.call('POST', `/listings/${first}/favourite`, traveller.token);
    expect((await t.call('POST', `/listings/${draft}/favourite`, traveller.token)).status).toBe(404);
    expect((await t.call('POST', `/listings/${first}/favourite`)).status).toBe(401);
    await t.call('POST', `/listings/${second}/archive`, host.token);
    expect((await t.list('/favourites', traveller.token)).map(each => [each.id, each.status])).toEqual([
      [second, 'archived'],
      [first, 'published'],
    ]);
    await t.call('POST', `/listings/${second}/unfavourite`, traveller.token);
    expect((await t.call('POST', `/listings/${second}/unfavourite`, traveller.token)).status).toBe(204);
    expect((await t.list('/favourites', traveller.token)).map(each => each.id)).toEqual([first]);
    expect(await t.list('/favourites', host.token)).toEqual([]);
  });

  it('places a listing and finds it inside a box (request 14)', async () => {
    const host = await t.account(['host']);
    const inside = await t.listing(host.token, { city: 'Brest' });
    const nowhere = await t.listing(host.token, { city: 'Brest' });
    expect((await t.call('GET', `/listings/${nowhere}`)).body.location).toBeNull();
    await t.call('PUT', `/listings/${inside}/location`, host.token, { latitude: 48.39, longitude: -4.49 });
    expect((await t.call('GET', `/listings/${inside}`)).body.location).toEqual({ latitude: 48.39, longitude: -4.49 });
    expect((await t.list('/listings?south=48.39&west=-4.5&north=48.4&east=-4.49')).map(each => each.id)).toEqual([
      inside,
    ]);
    expect((await t.list('/listings?city=Lyon&south=48&west=-5&north=49&east=-4')).map(each => each.id)).toEqual([]);
    for (const query of ['', 'south=48', 'south=49&west=-5&north=48&east=-4', 'south=48&west=-5&north=91&east=-4'])
      expect((await t.call('GET', `/listings?${query}`)).status).toBe(400);
    expect(
      (await t.call('PUT', `/listings/${inside}/location`, host.token, { latitude: 0, longitude: 180.5 })).status,
    ).toBe(409);
    expect(
      (await t.call('PUT', `/listings/${inside}/location`, host.token, { latitude: '1', longitude: 0 })).status,
    ).toBe(400);
  });
});
