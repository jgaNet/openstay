// The way to a step of a visit's guide (web/src/lib/wayTo.ts), without a browser: a route from where the person is, on foot when
// the step is near — by their position when the device gives it, else when the walk is started.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { WALKABLE_KM, kmBetween, wayTo } from '../../web/src/lib/wayTo.ts';

const MUSEUM = { lat: 46.1527, lng: -1.1513 };
const OLD_PORT = { lat: 46.1575, lng: -1.1525 };
const PARIS = { lat: 48.8566, lng: 2.3522 };
const ROUTES = { url: 'https://www.google.com/maps/dir/?api=1&destination={to}', onFoot: '&travelmode=walking' };
const ROUTE = 'https://www.google.com/maps/dir/?api=1&destination=46.1527%2C-1.1513';

test('two points are as far apart as the crow flies', () => {
  assert.equal(kmBetween(MUSEUM, MUSEUM), 0);
  assert.ok(kmBetween(OLD_PORT, MUSEUM) < WALKABLE_KM);
  assert.ok(Math.abs(kmBetween(PARIS, MUSEUM) - 396) < 10);
});

test('a step near the person is reached on foot, a far one as the map chooses', () => {
  assert.equal(wayTo(ROUTES, MUSEUM, OLD_PORT, false), `${ROUTE}&travelmode=walking`);
  assert.equal(wayTo(ROUTES, MUSEUM, PARIS, false), ROUTE);
  // Their position decides before the walk does: far from the step, even started.
  assert.equal(wayTo(ROUTES, MUSEUM, PARIS, true), ROUTE);
});

test('without their position, the walk started says they are there', () => {
  assert.equal(wayTo(ROUTES, MUSEUM, null, true), `${ROUTE}&travelmode=walking`);
  assert.equal(wayTo(ROUTES, MUSEUM, null, false), ROUTE);
});

test('a place without a point is reached by its name, and the route never carries where the person is', () => {
  assert.equal(
    wayTo(ROUTES, 'Musée Maritime, La Rochelle', OLD_PORT, true),
    'https://www.google.com/maps/dir/?api=1&destination=Mus%C3%A9e%20Maritime%2C%20La%20Rochelle&travelmode=walking',
  );
  assert.ok(!wayTo(ROUTES, MUSEUM, OLD_PORT, false).includes('origin'));
});
