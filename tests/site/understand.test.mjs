// The home page's reading of a sentence (web/static/understand.js): each sentence and the criteria it says, read on a fixed day,
// so that "ce week-end" and "le 10 juillet" always read the same. The script runs as the page runs it, in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const sandbox = { URLSearchParams, Intl };
vm.runInNewContext(readFileSync(new URL('../../web/static/understand.js', import.meta.url), 'utf8'), sandbox);
const U = sandbox.AkosteUnderstand;
/** The sandbox's values as this realm's, so that deepEqual compares their content only. */
const here = v => JSON.parse(JSON.stringify(v));
const understand = (...a) => U.understand(...a);
const chips = (...a) => here(U.chips(...a));
const searchQuery = (...a) => U.searchQuery(...a);

// A Monday.
const today = '2026-12-14';
const read = (text, lang = 'fr') => understand(text, { lang, today });
/** Only the fields a case names, the others left out of the comparison. */
const pick = (q, keys) => Object.fromEntries(keys.map(k => [k, q[k]]));
const expect = (text, want, lang) => {
  const q = read(text, lang);
  assert.deepEqual(JSON.parse(JSON.stringify(pick(q, Object.keys(want)))), want, text);
};

test('the placeholder reads whole: the town, the dates, the guests and the budget', () => {
  expect('Un appartement à Nantes du 12 au 15 mars, 2 adultes, moins de 100 € la nuit', {
    city: 'Nantes',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    nights: 3,
    guests: 2,
    maxPrice: 100,
    settings: [],
  });
});

test('a town keeps its accents and its capital, and a known town is found in lower case', () => {
  expect('Une maison à Étretat pour 4', { city: 'Étretat', guests: 4 });
  expect('maison douarnenez 10-17 juillet', { city: 'Douarnenez', checkIn: '2027-07-10', checkOut: '2027-07-17' });
  expect('Un studio près de Saint-Malo', { city: 'Saint-Malo' });
  expect('Un gîte à La Rochelle', { city: 'La Rochelle' });
  expect('Une chambre à Plougastel-Daoulas', { city: 'Plougastel-Daoulas' });
});

test('a region is searched as an area, and a town named in it wins', () => {
  const q = read('Une maison au bord de la mer en Bretagne pour 4, une semaine en juillet');
  assert.equal(q.city, null);
  assert.equal(q.region, 'Bretagne');
  assert.deepEqual({ ...q.area }, { south: '47.2', west: '-5.2', north: '48.95', east: '-1' });
  assert.deepEqual([...q.settings], ['seaside']);
  assert.equal(q.guests, 4);
  assert.equal(q.nights, 7);
  assert.equal(q.month, 6);
  assert.equal(q.checkIn, null, 'a month is no day: the dates are left to the person');
  expect('À Quimper, en Bretagne', { city: 'Quimper', region: null, area: null });
});

test('the surroundings are a setting only when no town is named; the kind of place always is', () => {
  expect('Un chalet à la montagne du 20 au 27 février, animaux acceptés', {
    settings: ['chalet', 'mountains'],
    pets: true,
    checkIn: '2027-02-20',
    checkOut: '2027-02-27',
  });
  expect('Une maison au bord de la mer à Douarnenez', { city: 'Douarnenez', settings: [] });
  expect('Un appartement vue mer à Nice', { city: 'Nice', settings: ['sea-view'] });
  expect('Une cabane dans les arbres', { settings: ['treehouse'] });
});

test('dates said every way a person says them', () => {
  expect('du 28 juin au 3 juillet', { checkIn: '2027-06-28', checkOut: '2027-07-03', nights: 5 });
  expect('du 10/07 au 17/07', { checkIn: '2027-07-10', checkOut: '2027-07-17' });
  expect('le 14 juillet pour une semaine', { checkIn: '2027-07-14', checkOut: '2027-07-21', nights: 7 });
  expect('à partir du 20 décembre, 3 nuits', { checkIn: '2026-12-20', checkOut: '2026-12-23', nights: 3 });
  expect('du 30 décembre au 2 janvier', { checkIn: '2026-12-30', checkOut: '2027-01-02', nights: 3 });
  expect('du 1er au 3 août', { checkIn: '2027-08-01', checkOut: '2027-08-03' });
  // Read on a Monday: the weekend is Friday to Sunday.
  expect('Une chambre à la campagne ce week-end, à moins de 70 €', {
    checkIn: '2026-12-18',
    checkOut: '2026-12-20',
    maxPrice: 70,
    settings: ['countryside'],
  });
  expect('ce soir', { checkIn: '2026-12-14', checkOut: '2026-12-15' });
  expect('demain pour 2 nuits', { checkIn: '2026-12-15', checkOut: '2026-12-17' });
  expect('du 31 février au 3 mars', { checkIn: null });
});

test('the guests: counted, said in words, or as a couple', () => {
  expect('2 adultes et 2 enfants', { guests: 4 });
  expect('pour quatre', { guests: 4 });
  expect('à deux', { guests: 2 });
  expect('en couple', { guests: 2 });
  expect('seul', { guests: 1 });
  expect('pour 3 nuits', { guests: null, nights: 3 });
  expect('un appartement', { guests: null });
});

test('the budget, a hotel, pets and free stays', () => {
  expect('max 80€', { maxPrice: 80 });
  expect('120 € par nuit', { maxPrice: 120 });
  expect('budget de 90 euros', { maxPrice: 90 });
  expect('un hôtel à Lyon', { city: 'Lyon', kind: 'hotels' });
  expect('avec mon chien', { pets: true });
  expect('du couchsurfing à Lisbonne', { city: 'Lisbonne', free: true });
  expect('chez un ami', { guests: null, city: null });
});

test('in English', () => {
  expect(
    'A flat in Lisbon from the 10th to the 17th of July for 4, under €120 a night',
    { city: 'Lisbon', checkIn: '2027-07-10', checkOut: '2027-07-17', guests: 4, maxPrice: 120 },
    'en',
  );
  expect(
    'July 10-17, two of us, sea view',
    { checkIn: '2027-07-10', checkOut: '2027-07-17', guests: 2, settings: ['sea-view'] },
    'en',
  );
  expect('A nice cabin in the mountains this weekend with my dog', { city: null, settings: ['cabin', 'mountains'], pets: true, checkIn: '2026-12-18' }, 'en'); // prettier-ignore
  expect('A seaside home in Brittany', { region: 'Brittany', settings: ['seaside'] }, 'en');
});

test('a sentence that says nothing says nothing', () => {
  const q = read('Bonjour');
  assert.deepEqual(chips(q, 'fr'), []);
  assert.equal(searchQuery(q), 'south=-85&west=-180&north=85&east=180&guests=2');
});

test('the chips say what was read, in the order a search form asks', () => {
  const q = read(
    'Une maison au bord de la mer à Douarnenez pour 4, du 10 au 17 juillet, moins de 150 €, avec le chien',
  );
  assert.deepEqual(
    chips(q, 'fr').map(c => [c.field, c.text.replace(/ | /g, ' ')]),
    [
      ['place', 'Douarnenez'],
      ['dates', '10/07/2027 – 17/07/2027 · 7 nuits'],
      ['guests', '4 voyageurs'],
      ['maxPrice', '150 € max la nuit'],
      ['pets', 'Animaux acceptés'],
    ],
  );
  const loose = read('une semaine en juillet en Bretagne');
  assert.deepEqual(
    chips(loose, 'fr').map(c => [c.field, c.loose || false, c.text]),
    [
      ['place', false, 'Bretagne'],
      ['dates', true, '7 nuits · en juillet · dates à choisir'],
    ],
  );
  assert.equal(chips(read('July 10-17 in Rome', 'en'), 'en')[1].text, '10–17 Jul · 7 nights');
});

test("the search page's address carries every criterion read, and only those", () => {
  const q = read(
    'Une maison au bord de la mer à Douarnenez pour 4, du 10 au 17 juillet, moins de 150 €, avec le chien',
  );
  assert.equal(
    searchQuery(q),
    'city=Douarnenez&checkIn=2027-07-10&checkOut=2027-07-17&guests=4&maxPrice=150&pets=true&kind=homes',
  );
  assert.equal(
    searchQuery(read('Une cabane dans les arbres en Dordogne')),
    'region=Dordogne+%2824%29&guests=2&settings=treehouse',
  );
  assert.equal(searchQuery(read('un hôtel à Lyon')), 'city=Lyon&guests=2&kind=hotels');
});

test('today must be given: a reading never falls back on the machine’s day', () => {
  assert.throws(() => understand('ce week-end', { lang: 'fr' }), /today must be a YYYY-MM-DD day/);
});

test('the place blank takes a town or a region, in either language', () => {
  assert.deepEqual(here(U.placeOf('bretagne', 'fr')), {
    city: null,
    region: 'Bretagne',
    area: { south: '47.2', west: '-5.2', north: '48.95', east: '-1' },
    radius: null,
  });
  assert.deepEqual(here(U.placeOf('Brittany', 'en')).region, 'Brittany');
  assert.deepEqual(here(U.placeOf('saint-malo', 'fr')), { city: 'Saint-Malo', region: null, area: null, radius: null });
  assert.deepEqual(here(U.placeOf('plougastel', 'fr')), { city: 'Plougastel', region: null, area: null, radius: null });
  assert.deepEqual(here(U.placeOf('  ', 'fr')), { city: null, region: null, area: null, radius: null });
  assert.deepEqual(here(U.placeOf("autour d'Annecy", 'fr')), {
    city: 'Annecy',
    region: null,
    area: null,
    radius: '50',
  });
  assert.deepEqual(here(U.placeOf('Lisbonne, Porto', 'fr')).city, 'Lisbonne, Porto');
  assert.deepEqual(here(U.placeOf('within 20 km of Lyon', 'en')).radius, '20');
  assert.ok(U.placeNames('fr').includes('Lisbonne') && !U.placeNames('fr').includes('Lisbon'));
  assert.ok(U.placeNames('en').includes('Brittany'));
});

test('the blanks say the criteria, a question where nothing is said yet', () => {
  const words = (q, lang) => {
    const b = here(U.blanks(q, lang));
    return Object.fromEntries(
      Object.entries(b).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.map(x => x.text) : (v.empty ? '?' : v.loose ? '~' : '') + v.text.replace(/[  ]/g, ' '),
      ]),
    );
  };
  assert.deepEqual(words(read(''), 'fr'), {
    kind: 'un logement',
    place: '?où ?',
    dates: '?quand ?',
    guests: '2 voyageurs',
    budget: '?à tout prix',
    extras: [],
  });
  assert.deepEqual(
    words(read('Une maison à Douarnenez pour 4, du 10 au 17 juillet, moins de 150 €, avec le chien'), 'fr'),
    {
      kind: 'une maison ou un appartement',
      place: 'à Douarnenez',
      dates: 'du 10/07/2027 au 17/07/2027',
      guests: '4 voyageurs',
      budget: 'à 150 € max la nuit',
      extras: ['Animaux acceptés'],
    },
  );
  assert.deepEqual(
    words(read('une semaine en juillet dans les Alpes, un chalet'), 'fr').dates,
    '~en juillet (7 nuits)',
  );
  assert.equal(words(read('un chalet dans les Alpes'), 'fr').place, 'dans les Alpes');
  assert.equal(words(read('du 28 juin au 3 juillet'), 'fr').dates, 'du 28/06/2027 au 03/07/2027');
  assert.equal(words(read('un hôtel à Lyon'), 'fr').kind, "une chambre d'hôtel");
  assert.equal(words(read('couchsurfing à Lisbonne'), 'fr').kind, 'un accueil gratuit');
  assert.deepEqual(words(read('A flat in Lisbon July 10-17 for 4', 'en'), 'en'), {
    kind: 'a house or a flat',
    place: 'in Lisbon',
    dates: 'from 10 to 17 Jul',
    guests: '4 guests',
    budget: '?at any price',
    extras: [],
  });
});

test('the sentence an assistant is sent says what the blanks say, and leaves the questions out', () => {
  assert.equal(
    U.sentence(read('Une maison à Douarnenez pour 4, du 10 au 17 juillet, moins de 150 €, avec le chien'), 'fr'),
    'Je cherche une maison ou un appartement à Douarnenez du 10/07/2027 au 17/07/2027 pour 4 voyageurs, à 150 € max la nuit, animaux acceptés.',
  );
  assert.equal(U.sentence(read(''), 'fr'), 'Je cherche un logement pour 2 voyageurs.');
  assert.equal(
    U.sentence(read('A cabin in the Alps for two, sea view', 'en'), 'en'),
    "I'm looking for a place to stay in the Alps for 2 guests, sea view, cabin.",
  );
});

test('several towns, said one or the other, searched together, in the order said', () => {
  expect("Une chambre d'hôtel à Lisbonne ou à Porto ce week-end", { city: 'Lisbonne, Porto', radius: null });
  expect('Un appartement à Saint-Malo ou Rennes', { city: 'Saint-Malo, Rennes' });
  expect('A flat in London or Paris', { city: 'London, Paris' }, 'en');
  const q = read("Une chambre d'hôtel à Lisbonne ou à Porto ce week-end");
  assert.equal(U.blanks(q, 'fr').place.text, 'à Lisbonne ou Porto');
  assert.match(searchQuery(q), /^city=Lisbonne%2C\+Porto&/);
});

test('a radius around the town: the kilometres said, rounded up to one the search offers, or 50 km for "around"', () => {
  expect("Une maison à 30 km autour d'Annecy", { city: 'Annecy', radius: '50' });
  expect('Un gîte près de Lyon', { city: 'Lyon', radius: '50' });
  expect('Un gîte à 10 km de Lyon', { city: 'Lyon', radius: '20' });
  expect('A cottage within 150 km of Bordeaux', { city: 'Bordeaux', radius: '100' }, 'en');
  expect('Une maison en Bretagne à moins de 90 €', { city: null, radius: null });
  const q = read("Une maison à 30 km autour d'Annecy");
  assert.equal(U.blanks(q, 'fr').place.text.replace(/\s/g, ' '), "à 50 km autour d'Annecy");
  assert.equal(U.blanks(read('Un gîte près de Lyon'), 'fr').place.text, 'à 50 km autour de Lyon');
  assert.equal(U.blanks(read('A cottage near Lyon', 'en'), 'en').place.text, 'within 50 km of Lyon');
  assert.match(searchQuery(q), /^city=Annecy&radius=50&/);
});

test('a month and its nights, no day, are searched as flexible dates over the month', () => {
  assert.equal(
    searchQuery(read('Une maison en Bretagne, une semaine en juillet'), { today }),
    'region=Bretagne&from=2027-07-01&to=2027-08-01&nights=7&guests=2&kind=homes',
  );
  // This month, from today.
  assert.match(searchQuery(read('3 nuits à Lyon en décembre'), { today }), /from=2026-12-14&to=2027-01-01&nights=3/);
  // No day to read from, or no nights: no period.
  assert.doesNotMatch(searchQuery(read('Une maison en Bretagne, une semaine en juillet')), /from=/);
  assert.doesNotMatch(searchQuery(read('Lyon en juillet'), { today }), /from=/);
});

test('a region of France is searched by its ISO 3166-2 code, named in either language; any other place by its area', () => {
  assert.equal(U.regionCode('Bretagne'), 'FR-BRE');
  assert.equal(U.regionCode('brittany'), 'FR-BRE');
  assert.equal(U.regionCode('Occitanie'), 'FR-OCC');
  assert.equal(U.regionCode('Alpes'), null);
  // A département, by its name, its number or both, is a region of its own; a town of the same name stays the town.
  assert.equal(U.regionCode('Finistère'), 'FR-29');
  assert.equal(U.regionCode('Finistère (29)'), 'FR-29');
  assert.equal(U.regionCode('2a'), 'FR-2A');
  assert.equal(U.regionCode('Guadeloupe'), 'FR-971');
  assert.equal(U.placeOf('29').region, 'Finistère (29)');
  assert.equal(U.placeOf('haute-savoie').region, 'Haute-Savoie (74)');
  assert.equal(U.placeOf('Paris').city, 'Paris');
  assert.equal(U.regionIn('Finistère (29)'), 'dans le département Finistère (29)');
  assert.deepEqual([...U.areasLike('savoie')], ['Savoie (73)', 'Haute-Savoie (74)']);
  assert.deepEqual([...U.areasLike('bret')], ['Bretagne']);
  expect('Une maison dans le Finistère pour 4', { region: 'Finistère (29)', guests: 4 });
  assert.equal(
    searchQuery(read('Une maison dans le Finistère pour 4')),
    'region=Finist%C3%A8re+%2829%29&guests=4&kind=homes',
  );
  // Said in a sentence, a département comes after a word of place, and a common word is never one.
  assert.equal(read('Un appartement pas cher à Lyon').region, null);
  expect('Une semaine en Pays de la Loire', { region: 'Pays de la Loire', city: null });
  expect("Une maison en Provence-Alpes-Côte d'Azur", { region: "Provence-Alpes-Côte d'Azur" });
  expect('Un gîte en Occitanie pour 4', { region: 'Occitanie', guests: 4 });
  assert.equal(searchQuery(read('Un gîte en Occitanie pour 4')), 'region=Occitanie&guests=4&kind=homes');
  assert.match(
    searchQuery(read('Un chalet dans les Alpes')),
    /^south=44&west=5\.5&north=46\.5&east=7\.8&region=Alpes&/,
  );
});
