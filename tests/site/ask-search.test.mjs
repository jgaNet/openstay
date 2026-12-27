// The request's sentence on the search page (web/src/lib/askSearch.ts), without a browser: the clauses every filter is said by, in
// French and in English, one value and several; the search's address read into the criteria the sentence shows and back, every
// filter kept; a month and its nights as a period; what the sentence says beyond understand.js (a journey, a period, the map's
// zone); the sentence an assistant receives. Node strips the files' types; understand.js runs as the page runs it, in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import {
  clausesOf,
  criteriaOf,
  filterParams,
  listed,
  moreSaid,
  periodOf,
  queryOf,
  sentenceOf,
} from '../../web/src/lib/askSearch.ts';
import { ASK_WORDS } from '../../web/src/lib/askWords.ts';

const sandbox = { URLSearchParams, Intl };
vm.runInNewContext(readFileSync(new URL('../../web/static/understand.js', import.meta.url), 'utf8'), sandbox);
const U = sandbox.AkosteUnderstand;
const here = v => JSON.parse(JSON.stringify(v));

const FR = ASK_WORDS.fr;
const EN = ASK_WORDS.en;
const EMPTY = { city: null, region: null, area: null, radius: null, checkIn: null, checkOut: null, nights: null, month: null, guests: 2, maxPrice: null, pets: false, free: false, kind: null, settings: [], instant: false, flexibleCancellation: false, verified: false, minRating: '', deals: false, writtenIn: '', amenities: [] }; // prettier-ignore
const texts = c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.text]));

test('a list reads as a sentence lists it', () => {
  assert.equal(listed(['Wi-Fi'], 'et'), 'Wi-Fi');
  assert.equal(listed(['Wi-Fi', 'parking'], 'et'), 'Wi-Fi et parking');
  assert.equal(listed(['Wi-Fi', 'cuisine', 'parking'], 'et'), 'Wi-Fi, cuisine et parking');
});

test('no filter, no clause: the sentence stays as short as the home page says it', () => {
  assert.deepEqual(clausesOf(EMPTY, FR.clauses), {});
});

test('each filter is a clause, in French, with one value', () => {
  const c = { ...EMPTY, minRating: '4', amenities: ['wifi'], settings: ['seaside'], pets: true, writtenIn: 'en' };
  assert.deepEqual(texts(clausesOf(c, FR.clauses)), {
    rating: 'noté 4 et plus',
    amenities: 'avec Wi-Fi',
    setting: 'au bord de la mer',
    options: 'animaux acceptés',
    language: 'annonce en anglais',
  });
});

test('each filter is a clause, in French, with several values', () => {
  const c = { ...EMPTY, minRating: '4.5', amenities: ['wifi', 'kitchen', 'parking'], settings: ['mountains', 'lakeside'], pets: true, instant: true, flexibleCancellation: true, verified: true, deals: true }; // prettier-ignore
  assert.deepEqual(texts(clausesOf(c, FR.clauses)), {
    rating: 'noté 4,5 et plus',
    amenities: 'avec Wi-Fi, cuisine et parking',
    setting: "à la montagne et au bord d'un lac",
    options: 'animaux acceptés, réservation instantanée, annulation flexible, annonce vérifiée et à prix réduit',
  });
});

test('each filter is a clause, in English, one value and several', () => {
  assert.deepEqual(
    texts(clausesOf({ ...EMPTY, amenities: ['pool'], flexibleCancellation: true, writtenIn: 'fr' }, EN.clauses)),
    {
      amenities: 'with a pool',
      options: 'flexible cancellation',
      language: 'a listing in French',
    },
  );
  const c = { ...EMPTY, minRating: '4.5', amenities: ['wifi', 'kitchen'], settings: ['seaside', 'city-centre'], pets: true, instant: true }; // prettier-ignore
  assert.deepEqual(texts(clausesOf(c, EN.clauses)), {
    rating: 'rated 4.5 and up',
    amenities: 'with Wi-Fi and a kitchen',
    setting: 'by the sea and in the city centre',
    options: 'pets welcome and instant booking',
  });
});

test('a setting a sentence said that the clause does not offer is said as understand.js says it', () => {
  const c = { ...EMPTY, settings: ['beachfront'] };
  const extras = U.blanks(c, 'fr').extras;
  assert.equal(
    clausesOf(c, FR.clauses, here(extras)).setting.text,
    extras[0].text.replace(/^./, ch => ch.toLowerCase()),
  );
});

test('the sentence an assistant receives says every clause, and is understand.js’s without them', () => {
  for (const [c, lang] of [
    [{ ...EMPTY, city: 'Lyon', checkIn: '2027-07-10', checkOut: '2027-07-17', maxPrice: 120 }, 'fr'],
    [{ ...EMPTY, region: 'Bretagne', month: 6, nights: 7, guests: 5 }, 'fr'],
    [{ ...EMPTY, city: 'Lisbon', guests: 3 }, 'en'],
  ])
    assert.equal(sentenceOf(here(U.blanks(c, lang)), {}, lang === 'fr' ? FR : EN), U.sentence(c, lang));
  const c = { ...EMPTY, city: 'Lyon', maxPrice: 120, minRating: '4.5', amenities: ['wifi', 'parking'], pets: true, writtenIn: 'en' }; // prettier-ignore
  assert.equal(
    sentenceOf(here(U.blanks(c, 'fr')), clausesOf(c, FR.clauses), FR),
    'Je cherche un logement à Lyon pour 2 voyageurs, à 120 € max la nuit, noté 4,5 et plus, avec Wi-Fi et parking, animaux acceptés, annonce en anglais.',
  );
});

const QUERY = { city: 'Lisbon', region: null, area: null, checkIn: '2027-03-12', checkOut: '2027-03-14', guests: 3, maxPrice: '120', pets: true, free: false, instant: true, flexibleCancellation: true, verified: true, minRating: '4.5', deals: true, writtenIn: 'en', venues: false, amenities: ['wifi', 'kitchen'], settings: ['seaside'], kind: 'homes', sort: 'rating', radius: '20', travel: '', flexible: false, from: '', to: '', nights: 0 }; // prettier-ignore

test('every filter of the address is in the sentence’s criteria, and searched again as it was', () => {
  const today = '2027-01-10';
  assert.deepEqual(queryOf(criteriaOf(QUERY), { today }), QUERY);
  const journey = { ...QUERY, radius: '', travel: 'transit-120' };
  assert.deepEqual(queryOf(criteriaOf(journey), { today }), journey);
  const period = {
    ...QUERY,
    checkIn: '',
    checkOut: '',
    flexible: true,
    from: '2027-07-01',
    to: '2027-07-08',
    nights: 3,
  };
  assert.deepEqual(queryOf(criteriaOf(period), { today }), period);
  const region = { ...QUERY, city: '', region: 'Bretagne', area: { south: '47', west: '-5', north: '49', east: '-1' }, radius: '' }; // prettier-ignore
  assert.deepEqual(queryOf(criteriaOf(region), { today }), region);
});

test('the map moved: a region is kept only while the map shows it, and a radius is a town’s', () => {
  const area = { south: '1', west: '2', north: '3', east: '4' };
  const q = queryOf({ ...criteriaOf(QUERY) }, { area, today: '2027-01-10' });
  assert.deepEqual(q.area, area);
  assert.equal(q.radius, '');
  const region = criteriaOf({ ...QUERY, city: '', region: 'Bretagne', area: { south: '47', west: '-5', north: '49', east: '-1' } }); // prettier-ignore
  assert.equal(queryOf(region, { area, today: '2027-01-10' }).region, null);
});

test('a month and its nights are searched as a period, from today in this month', () => {
  assert.deepEqual(periodOf(6, 4, '2027-01-10'), { from: '2027-07-01', to: '2027-08-01' });
  assert.deepEqual(periodOf(0, 4, '2027-01-10'), { from: '2027-01-10', to: '2027-02-01' });
  assert.deepEqual(periodOf(0, 4, '2027-03-10'), { from: '2028-01-01', to: '2028-02-01' });
  assert.equal(periodOf(1, 30, '2027-01-10'), null);
  const q = queryOf({ ...EMPTY, city: 'Annecy', month: 6, nights: 4 }, { today: '2027-01-10' });
  assert.deepEqual([q.flexible, q.from, q.to, q.nights], [true, '2027-07-01', '2027-08-01', 4]);
});

test('the search page says a journey, a period and the map’s zone; the home page says what understand.js says', () => {
  const more = { inArea: 'dans la zone de la carte', journey: 'à {t} de {p}', between: 'entre le {a} et le {b}', or: 'ou', night: ['{n} nuit', '{n} nuits'], suggested: '', around: '', radii: [['transit-60', '1 h en train']], flexible: '', from: '', to: '', nights: '' }; // prettier-ignore
  const c = {
    ...EMPTY,
    city: 'Annecy',
    travel: 'transit-60',
    flexible: true,
    from: '2027-07-01',
    to: '2027-07-08',
    nights: 3,
  };
  const b = here(U.blanks(c, 'fr'));
  const said = moreSaid(b, c, more, 'fr');
  assert.equal(said.place.text, "à 1 h en train d'Annecy");
  assert.equal(said.dates.text, 'entre le 01/07/2027 et le 08/07/2027 (3 nuits)');
  assert.equal(moreSaid(b, { ...EMPTY, area: { south: '1' } }, more, 'fr').place.text, 'dans la zone de la carte');
  assert.equal(moreSaid(b, c, undefined, 'fr'), b);
});

test('the home page sends the filters only the clauses say, in the search page’s parameters', () => {
  assert.equal(filterParams(EMPTY), '');
  assert.equal(
    filterParams({ ...EMPTY, instant: true, flexibleCancellation: true, verified: true, minRating: '4', deals: true, writtenIn: 'de', amenities: ['wifi', 'pool'] }), // prettier-ignore
    'instant=true&cancellation=flexible&verified=true&minRating=4&deals=true&writtenIn=de&amenities=wifi%2Cpool',
  );
});
