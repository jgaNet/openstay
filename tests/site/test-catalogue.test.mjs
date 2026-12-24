/**
 * The test catalogue (deployments/test/catalogue.mjs, ADR 212) as seed.mjs makes it: what a search of it finds is held end to end by
 * test-catalogue.e2e.spec.ts; this holds what the catalogue says of every listing, without a server.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CHEF_LIEU_LISTINGS,
  PER_TOURIST_TOWN,
  PHOTOS_BY_SETTING,
  TOURIST_TOWNS,
  catalogue,
} from '../../deployments/test/catalogue.mjs';

const listings = catalogue();
const photoId = url => Number(/\/id\/(\d+)\//.exec(url)[1]);

test('every listing has its own title, so that a second run finds it and makes it only once', () => {
  assert.equal(listings.length, CHEF_LIEU_LISTINGS + TOURIST_TOWNS.length * PER_TOURIST_TOWN);
  assert.equal(new Set(listings.map(each => each.title)).size, listings.length);
});

test('the first thousand keep the titles they were published under', () => {
  assert.equal(listings[0].title, 'Maison tout confort à Bourg-en-Bresse — test 0001');
  assert.equal(listings[1].title, 'Chambre d’hôtes au cœur de la ville à Laon — test 0002');
  assert.equal(listings[999].title.endsWith('— test 1000'), true);
});

test('Avignon and Aix-en-Provence each have at least five listings, a free one and every cancellation policy', () => {
  for (const town of ['Avignon', 'Aix-en-Provence', 'Arles', 'Marseille']) {
    const here = listings.filter(each => each.place.town === town);
    assert.ok(here.length >= 5, `${town}: ${here.length}`);
    assert.ok(here.some(each => each.free));
    assert.ok(here.some(each => each.body.nightlyPrice > 0));
    assert.deepEqual(
      new Set(here.map(each => each.body.cancellationPolicy)),
      new Set(['flexible', 'moderate', 'strict']),
    );
  }
});

test('a photo shows the place’s setting: the sea in Marseille and Cassis, the mountains at Chamonix, never a lake in a port', () => {
  for (const each of listings)
    assert.ok(PHOTOS_BY_SETTING[each.setting].includes(photoId(each.photo)), `${each.title}: ${each.photo}`);
  for (const town of ['Marseille', 'Cassis', 'Nice', 'Saint-Malo'])
    assert.ok(
      listings.filter(each => each.place.town === town).every(each => each.setting === 'sea'),
      town,
    );
  assert.ok(
    listings.filter(each => each.place.town === 'Chamonix-Mont-Blanc').every(each => each.setting === 'mountain'),
  );
});

test('no photo is a landmark of another country', () => {
  const used = new Set(listings.map(each => photoId(each.photo)));
  for (const landmark of [43, 49, 122, 193, 1040, 1048]) assert.equal(used.has(landmark), false, String(landmark));
});

test('every paid listing declares a tourist tax, in cents a guest a night; a free one declares none', () => {
  for (const each of listings)
    if (each.free) assert.equal(each.touristTax, null);
    else assert.ok(Number.isInteger(each.touristTax) && each.touristTax > 0, each.title);
});
