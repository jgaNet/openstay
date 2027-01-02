// The walk (web/src/lib/walk.ts, ADR 245), without a browser: which place is told (within 50 metres, not heard yet, a visit's guide
// first), which is pointed to next, and how its direction is said.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bearing, directionOf, metres, nextPlace, placeToTell, sayNext, tellingOf } from '../../web/src/lib/walk.ts';

// Nîmes: the arena, the Maison Carrée (about 500 m north-west of it), and the walker at the arena's door.
const ARENA = {
  id: 'arenes',
  title: 'Les Arènes',
  kind: 'site',
  point: { lat: 43.8348, lng: 4.3597 },
  summary: 'Un amphithéâtre romain.',
};
const MAISON = {
  id: 'maison',
  title: 'La Maison Carrée',
  kind: 'site',
  point: { lat: 43.8384, lng: 4.3561 },
  summary: null,
};
const GUIDED = {
  id: 'visit:V1',
  title: 'Visite des Arènes',
  kind: 'visit',
  point: { lat: 43.8349, lng: 4.3598 },
  summary: null,
  tripId: 'T1',
};
const DOOR = { lat: 43.8351, lng: 4.3596 };

test('distances and bearings', () => {
  const d = metres(ARENA.point, MAISON.point);
  assert.ok(d > 450 && d < 550, String(d));
  const b = bearing(ARENA.point, MAISON.point);
  assert.ok(b > 300 && b < 340, String(b));
});

test('the place told is the nearest within 50 metres not heard yet, a visit with a guide first', () => {
  assert.equal(placeToTell([ARENA, MAISON], DOOR, new Set())?.id, 'arenes');
  assert.equal(placeToTell([ARENA, GUIDED, MAISON], DOOR, new Set())?.id, 'visit:V1');
  assert.equal(placeToTell([ARENA, MAISON], DOOR, new Set(['arenes'])), null);
  assert.equal(placeToTell([MAISON], DOOR, new Set()), null);
});

test('the next place is the nearest not heard yet, past 50 metres and within a kilometre and a half', () => {
  const next = nextPlace([ARENA, MAISON], DOOR, new Set(['arenes']));
  assert.equal(next.place.id, 'maison');
  assert.equal(nextPlace([ARENA, MAISON], DOOR, new Set(['arenes', 'maison'])), null);
  const far = { ...MAISON, id: 'pont', point: { lat: 43.9475, lng: 4.5353 } };
  assert.equal(nextPlace([far], DOOR, new Set()), null);
});

test('its direction is said by the walker’s heading when they move, by the compass otherwise', () => {
  assert.equal(directionOf(320, null, 'fr'), 'au nord-ouest');
  assert.equal(directionOf(320, 320, 'fr'), 'droit devant');
  assert.equal(directionOf(320, 230, 'fr'), 'sur votre droite');
  assert.equal(directionOf(320, 50, 'en'), 'on your left');
  assert.equal(directionOf(320, 140, 'en'), 'behind you');
  const next = nextPlace([ARENA, MAISON], DOOR, new Set(['arenes']));
  assert.match(sayNext(next, null, 'fr'), /^À \d+0 mètres au nord-ouest, La Maison Carrée\.$/);
  assert.match(sayNext(next, null, 'en'), /^\d+0 metres to the north-west, La Maison Carrée\.$/);
});

test('what is told: the title and the summary, cut at a sentence near 600 characters', () => {
  assert.equal(tellingOf(MAISON), 'La Maison Carrée.');
  assert.equal(tellingOf(ARENA), 'Les Arènes. Un amphithéâtre romain.');
  const long = tellingOf({ title: 'T', summary: 'Une phrase assez longue pour compter. '.repeat(30) });
  assert.ok(long.length <= 610 && long.endsWith('.'), long.slice(-20));
});
