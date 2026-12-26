/**
 * What the traveller's dashboard (today/) works out from what the API answers (web/src/lib/travellerToday.ts), without a browser:
 * the trip it is about, how far it is, where each stage sleeps, what is due first and in which order, the budget, the search of what
 * to add and the day a thing is added on. Node strips the file's types; it imports nothing.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  arrivalStage,
  budgetOf,
  countdown,
  dayFor,
  dueFirst,
  focusStage,
  keptAs,
  linkIn,
  matches,
  nameOfLink,
  nextLeg,
  pickTrip,
  stageState,
  todoOf,
} from '../../web/src/lib/travellerToday.ts';

const place = name => ({ name, lat: 43.6, lng: 3.9 });
const stage = (id, checkIn, checkOut, more = {}) => ({
  id,
  place: place(id),
  checkIn,
  checkOut,
  nights: Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000),
  booking: null,
  ...more,
});
const mine = (id, more = {}) => ({
  id,
  listingId: `l-${id}`,
  status: 'confirmed',
  checkIn: '2027-07-10',
  checkOut: '2027-07-13',
  total: 42000,
  currency: 'EUR',
  stay: 'upcoming',
  paidAt: null,
  payment: { status: 'due', amount: 42000, dueBy: '2027-07-01T10:00:00.000Z' },
  ...more,
});
const trip = (stages, more = {}) => ({
  id: 't1',
  name: 'Provence',
  from: '2027-07-10',
  to: '2027-07-17',
  stages,
  visits: [],
  members: [],
  ...more,
});
const now = (today, more = {}) => ({ today, phase: 'before', stage: null, nextStage: null, leaving: null, problems: [], ...more }); // prettier-ignore

test('the trip under way is the one shown, else the next to start; none when every trip is over', () => {
  const trips = [
    { id: 'past', from: '2027-01-01', to: '2027-01-05' },
    { id: 'later', from: '2027-09-01', to: '2027-09-05' },
    { id: 'soon', from: '2027-07-10', to: '2027-07-17' },
  ];
  assert.equal(pickTrip(trips, '2027-06-01').id, 'soon');
  assert.equal(pickTrip(trips, '2027-07-12').id, 'soon');
  assert.equal(pickTrip(trips, '2027-07-18').id, 'later');
  assert.equal(pickTrip(trips, '2027-10-01'), null);
});

test('the countdown says the days to the start, then the day of the trip among its days', () => {
  const t = { from: '2027-07-10', to: '2027-07-17' };
  assert.deepEqual(countdown(t, '2027-07-05'), { kind: 'in', days: 5 });
  assert.deepEqual(countdown(t, '2027-07-09'), { kind: 'tomorrow' });
  assert.deepEqual(countdown(t, '2027-07-10'), { kind: 'today' });
  assert.deepEqual(countdown(t, '2027-07-11'), { kind: 'day', day: 2, of: 8 });
  assert.deepEqual(countdown(t, '2027-07-17'), { kind: 'day', day: 8, of: 8 });
  assert.deepEqual(countdown(t, '2027-07-18'), { kind: 'over' });
});

test('a stage sleeps in a booking paid or to pay, a companion’s booking, nights booked elsewhere, or nowhere', () => {
  const held = id => ({ booking: { id, cancelled: false } });
  assert.equal(stageState(stage('a', '2027-07-10', '2027-07-13', held('b1')), [mine('b1', { paidAt: '2027-06-01' })]).kind, 'paid'); // prettier-ignore
  const toPay = stageState(stage('a', '2027-07-10', '2027-07-13', held('b1')), [mine('b1')]);
  assert.equal(toPay.kind, 'toPay');
  assert.equal(toPay.dueBy, '2027-07-01T10:00:00.000Z');
  assert.equal(toPay.amount, 42000);
  assert.equal(stageState(stage('a', '2027-07-10', '2027-07-13', held('b9')), []).kind, 'booked');
  assert.equal(stageState(stage('a', '2027-07-10', '2027-07-13', held('b1')), [mine('b1', { status: 'requested' })]).kind, 'requested'); // prettier-ignore
  assert.equal(stageState(stage('a', '2027-07-10', '2027-07-13', { booking: { id: 'b1', cancelled: true } }), []).kind, 'cancelled'); // prettier-ignore
  const elsewhere = { name: 'Hôtel du Port', address: null, reference: null };
  assert.equal(
    stageState(stage('a', '2027-07-10', '2027-07-13', { bookedElsewhere: elsewhere }), []).kind,
    'elsewhere',
  );
  assert.equal(stageState(stage('a', '2027-07-10', '2027-07-13'), []).kind, 'none');
});

test('what is due comes in show_my_todo’s order, a payment of this trip first', () => {
  const t = trip([stage('a', '2027-07-10', '2027-07-13', { booking: { id: 'b2', cancelled: false } })]);
  const items = todoOf({
    bookings: [
      mine('b1', { listingId: 'other', payment: { status: 'due', amount: 100, dueBy: '2027-06-20T10:00:00.000Z' } }),
      mine('b2', { listingId: 'here' }),
      mine('b3', { status: 'requested', expiresAt: '2027-06-03T10:00:00.000Z' }),
      mine('b4', { stay: 'past', checkIn: '2027-05-20', checkOut: '2027-05-25', paidAt: '2027-05-01' }),
      mine('b5', { status: 'cancelled' }),
    ],
    today: '2027-06-01',
    titleOf: id => (id === 'here' ? 'Mas des Oliviers' : id),
    problems: [{ kind: 'stageNotBooked', stageId: 's2', place: 'Arles', day: '2027-07-13' }],
    trip: t,
    conversations: [
      { id: 'c1', listingId: 'here', unread: 2 },
      { id: 'c2', listingId: 'here', unread: 0 },
    ],
  });
  assert.deepEqual(
    items.map(i => i.kind),
    ['pay', 'pay', 'sleep', 'messages', 'review', 'waiting'],
  );
  assert.equal(items[0].bookingId, 'b1', 'the payment that lapses first comes first');
  const due = dueFirst(items, t);
  assert.equal(due.bookingId, 'b2', 'the payment of the trip shown is what is due first');
  assert.equal(due.title, 'Mas des Oliviers');
  assert.equal(dueFirst([{ kind: 'sleep', stageId: 's2', title: 'Arles' }], t).kind, 'sleep');
  assert.equal(dueFirst([{ kind: 'messages', title: 'x' }], t), null);
});

test('an arrival within a week and a stay under way are to prepare and confirm; a payment pending is nobody’s to do', () => {
  const items = todoOf({
    bookings: [
      mine('b1', { paidAt: '2027-06-01', checkIn: '2027-06-05' }),
      mine('b2', { paidAt: '2027-06-01', checkIn: '2027-06-20' }),
      mine('b3', { stay: 'ongoing', paidAt: '2027-05-01' }),
      mine('b4', { payment: { status: 'pending' } }),
    ],
    today: '2027-06-01',
    titleOf: id => id,
  });
  assert.deepEqual(
    items.map(i => `${i.kind}:${i.bookingId}`),
    ['arrival:b1', 'stay:b3'],
  );
});

test('the budget counts the traveller’s own bookings of the trip, what is paid and what is left; the others are uncounted', () => {
  const t = trip([
    stage('a', '2027-07-10', '2027-07-13', { booking: { id: 'b1', cancelled: false } }),
    stage('b', '2027-07-13', '2027-07-15', { booking: { id: 'b2', cancelled: false } }),
    stage('c', '2027-07-15', '2027-07-16', { booking: { id: 'b9', cancelled: false } }),
    stage('d', '2027-07-16', '2027-07-17', { bookedElsewhere: { name: 'Camping', address: null, reference: null } }),
    stage('e', '2027-07-17', '2027-07-18'),
  ]);
  const { lines, uncounted } = budgetOf(t, [mine('b1', { paidAt: '2027-06-01', total: 30000 }), mine('b2', { total: 12000 })]); // prettier-ignore
  assert.deepEqual(lines, [{ currency: 'EUR', total: 42000, paid: 30000, remaining: 12000 }]);
  assert.equal(uncounted, 2);
});

test('the stage shown is where the traveller is, else the next; the arrival told is the next from the day before', () => {
  const t = trip([stage('a', '2027-07-10', '2027-07-13'), stage('b', '2027-07-13', '2027-07-17')]);
  assert.equal(focusStage(t, now('2027-07-01', { nextStage: { id: 'a' } })).id, 'a');
  const during = now('2027-07-11', { phase: 'during', stage: { id: 'a' }, nextStage: { id: 'b' } });
  assert.equal(focusStage(t, during).id, 'a');
  assert.equal(arrivalStage(t, during).id, 'a');
  assert.equal(arrivalStage(t, { ...during, today: '2027-07-12' }).id, 'b');
  assert.deepEqual(
    Object.values(nextLeg(t, during)).map(s => s.id),
    ['a', 'b'],
  );
  assert.equal(nextLeg(t, now('2027-07-14', { phase: 'during', stage: { id: 'b' } })), null);
});

test('the search finds every word, without case or accents; a link is a link, its site its first name', () => {
  assert.equal(matches('chateau', 'Château des Baux'), true);
  assert.equal(matches('marché nuit', 'Le marché de nuit', null), true);
  assert.equal(matches('musée', 'Le marché'), false);
  assert.equal(matches('  ', 'anything'), true);
  assert.equal(linkIn('https://www.example.org/une-page'), 'https://www.example.org/une-page');
  assert.equal(linkIn('www.example.org/a'), 'https://www.example.org/a');
  assert.equal(linkIn('un restaurant'), null);
  assert.equal(linkIn('javascript:alert(1)'), null);
  assert.equal(nameOfLink('https://www.example.org/a'), 'example.org');
});

test('a thing is added on its own day within the stage, else from today on; one already in the trip is known by its title', () => {
  const s = { checkIn: '2027-07-10', checkOut: '2027-07-13' };
  assert.equal(dayFor({ day: '2027-07-12' }, s, '2027-07-01'), '2027-07-12');
  assert.equal(dayFor({ day: '2027-08-01' }, s, '2027-07-01'), '2027-07-10');
  assert.equal(dayFor({ day: null }, s, '2027-07-11'), '2027-07-11');
  const t = trip([], { visits: [{ id: 'v1', title: 'Château des Baux', day: '2027-07-11', time: null }] });
  assert.equal(keptAs(t, 'chateau des baux').day, '2027-07-11');
  assert.equal(keptAs(t, 'Arènes'), null);
});
