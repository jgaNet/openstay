// The walk (web/src/lib/walk.ts, ADR 245), without a browser: which place is told (within 25 metres, not heard yet, a visit's guide
// first), which is pointed to next, and how its direction is said.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import {
  bearing,
  directionOf,
  fromLine,
  inMetres,
  metres,
  nextPlace,
  nextTurn,
  placeNear,
  placesAhead,
  offRoute,
  placeToTell,
  routeOf,
  sayNext,
  tellingOf,
  turnOf,
} from '../../web/src/lib/walk.ts';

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
// Nearer: some 14 m from the arena's point, within the 25 metres a place is told at.
const AT_ARENA = { lat: 43.8349, lng: 4.3596 };

test('distances and bearings', () => {
  const d = metres(ARENA.point, MAISON.point);
  assert.ok(d > 450 && d < 550, String(d));
  const b = bearing(ARENA.point, MAISON.point);
  assert.ok(b > 300 && b < 340, String(b));
});

test('the place told is the nearest within 25 metres not heard yet, a visit with a guide first', () => {
  assert.equal(placeToTell([ARENA, MAISON], AT_ARENA, new Set())?.id, 'arenes');
  assert.equal(placeToTell([ARENA, GUIDED, MAISON], AT_ARENA, new Set())?.id, 'visit:V1');
  assert.equal(placeToTell([ARENA, MAISON], AT_ARENA, new Set(['arenes'])), null);
  assert.equal(placeToTell([MAISON], AT_ARENA, new Set()), null);
  assert.equal(placeToTell([ARENA], DOOR, new Set()), null, '33 m away is not near enough');
});

test('the next place is the nearest not heard yet, past 25 metres and within a kilometre and a half', () => {
  const next = nextPlace([ARENA, MAISON], DOOR, new Set(['arenes']));
  assert.equal(next.place.id, 'maison');
  assert.equal(nextPlace([ARENA, MAISON], DOOR, new Set(['arenes', 'maison'])), null);
  const far = { ...MAISON, id: 'pont', point: { lat: 43.9475, lng: 4.5353 } };
  assert.equal(nextPlace([far], DOOR, new Set()), null);
});

test('up next: the places ahead, the nearest first; the one the walker chose is pointed to until it is heard', () => {
  const temple = { ...MAISON, id: 'temple', title: 'Le temple de Diane', point: { lat: 43.8405, lng: 4.3495 } };
  assert.deepEqual(
    placesAhead([ARENA, temple, MAISON], AT_ARENA, new Set()).map(a => a.place.id),
    ['maison', 'temple'],
  );
  assert.equal(nextPlace([ARENA, temple, MAISON], AT_ARENA, new Set(), 'temple').place.id, 'temple');
  assert.equal(nextPlace([ARENA, temple, MAISON], AT_ARENA, new Set(['temple']), 'temple').place.id, 'maison');
  // A choice within 25 metres is the place told, not the one pointed to.
  assert.equal(nextPlace([ARENA, MAISON], AT_ARENA, new Set(), 'arenes').place.id, 'maison');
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

// The way to the Maison Carrée from the arena (ADR 247), as OpenStreetMap's routing service on foot answered it.
// It was asked from the arena's door, 40 m across the square from the path it starts on.
const ROUTE = routeOf(JSON.parse(readFileSync(new URL('./walk-route.json', import.meta.url), 'utf8')), DOOR);

test('the way on foot, as the routing service answers it', () => {
  assert.ok(ROUTE.line.length > 10);
  assert.equal(Math.round(ROUTE.metres), 507);
  assert.equal(ROUTE.steps[0].type, 'depart');
  assert.equal(ROUTE.steps.at(-1).type, 'arrive');
  // Each turn's place on the line, in order.
  const indexes = ROUTE.steps.map(s => s.index);
  assert.deepEqual(
    [...indexes].sort((a, b) => a - b),
    indexes,
  );
  assert.equal(routeOf({ code: 'NoRoute', routes: [] }), null);
  assert.equal(routeOf(null), null);
});

test('the next turn ahead of the walker, and how far it is', () => {
  // At the door: the first turn, right into Rue des Arènes, about 40 m ahead.
  const first = nextTurn(ROUTE, DOOR);
  assert.equal(turnOf(first.step, 'fr'), 'Tournez à droite sur Rue des Arènes');
  assert.equal(turnOf(first.step, 'en'), 'Turn right onto Rue des Arènes');
  assert.ok(first.metres > 30 && first.metres < 60, String(first.metres));
  assert.equal(turnOf(ROUTE.steps[2], 'fr'), 'Continuez sur Rue Fresque');
  assert.equal(turnOf(ROUTE.steps[2], 'en'), 'Carry on along Rue Fresque');
  // Past that turn, the next one.
  const past = nextTurn(ROUTE, ROUTE.steps[1].at);
  assert.notEqual(past.step, ROUTE.steps[1]);
  // At the end: the arrival.
  assert.equal(turnOf(nextTurn(ROUTE, ROUTE.line.at(-1)).step, 'fr'), 'Vous arrivez');
  assert.equal(inMetres(123, 'fr'), 'Dans 120 m');
  assert.equal(inMetres(12, 'en'), 'In 10 m');
  assert.equal(inMetres(2, 'fr'), 'Dans 5 m');
  assert.equal(turnOf({ type: 'turn', modifier: 'slight left', name: '' }, 'fr'), 'Prenez légèrement à gauche');
  assert.equal(
    turnOf({ type: 'roundabout', modifier: 'right', name: 'Avenue Feuchères' }, 'fr'),
    'Au rond-point, continuez sur Avenue Feuchères',
  );
});

test('a walker who leaves the way, by more than 40 metres', () => {
  // At the door, across the square from the start: on the way, as when it was asked.
  assert.ok(ROUTE.slack > 30 && ROUTE.slack < 50, String(ROUTE.slack));
  assert.equal(offRoute(ROUTE, DOOR), false);
  // Between two points of the line, on it.
  const [a, b] = [ROUTE.line[3], ROUTE.line[4]];
  assert.ok(fromLine(ROUTE.line, { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }) < 2);
  assert.equal(offRoute(ROUTE, { lat: ROUTE.line[5].lat + 0.0002, lng: ROUTE.line[5].lng }), false);
  assert.equal(offRoute(ROUTE, { lat: 43.83, lng: 4.365 }), true);
});

test('a place come within 150 metres is felt once, a place heard or felt already never', () => {
  const near = { ...MAISON, id: 'near', point: { lat: DOOR.lat + 0.001, lng: DOOR.lng } };
  assert.equal(placeNear([MAISON, near], DOOR, new Set(), new Set())?.id, 'near');
  assert.equal(placeNear([MAISON, near], DOOR, new Set(), new Set(['near'])), null);
  assert.equal(placeNear([MAISON, near], DOOR, new Set(['near']), new Set()), null);
  assert.equal(placeNear([MAISON], DOOR, new Set(), new Set()), null, 'the Maison Carrée is 460 m away');
});
