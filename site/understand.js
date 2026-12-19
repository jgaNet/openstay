// Reading a stay from a sentence (the home page's ask box, site/index.html and site/en/index.html): the place, the dates,
// the guests, the budget and the settings a person writes the way they would to a friend, read with rules written here —
// no model, nothing sent anywhere — into the criteria the search page takes (site/search/). What was read is shown as
// chips the person corrects before searching, so a sentence the rules misread is fixed in one click instead of trusted.
// A plain script with no module system: the page reads window.AkosteUnderstand, the tests run it in a sandbox.
// Today is given, never read here: the same sentence on the same day always reads the same.
(root => {
  'use strict';

  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");

  const MONTHS = {
    fr: [
      'janvier',
      'fevrier',
      'mars',
      'avril',
      'mai',
      'juin',
      'juillet',
      'aout',
      'septembre',
      'octobre',
      'novembre',
      'decembre',
    ],
    en: [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ],
  };
  /** The month a word names (a full name or its first three letters: "juil", "sept", "feb"), or -1. */
  const monthOf = (lang, w) => {
    if (!w || w.length < 3) return -1;
    const exact = MONTHS[lang].indexOf(w);
    if (exact >= 0) return exact;
    if (lang === 'fr' && w.startsWith('juil')) return 6;
    if (lang === 'fr' && w.startsWith('juin')) return 5;
    return MONTHS[lang].findIndex(m => m.startsWith(w) && !(lang === 'fr' && m.startsWith('ju') && w.length < 4));
  };

  const NUMBERS = {
    fr: {
      un: 1,
      une: 1,
      deux: 2,
      trois: 3,
      quatre: 4,
      cinq: 5,
      six: 6,
      sept: 7,
      huit: 8,
      neuf: 9,
      dix: 10,
      onze: 11,
      douze: 12,
    },
    en: {
      one: 1,
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
      ten: 10,
      eleven: 11,
      twelve: 12,
    },
  };
  const numberOf = (lang, w) => (/^\d+$/.test(w) ? Number(w) : NUMBERS[lang][w] || NaN);

  // Regions a sentence names instead of a town: searched as the map's rectangle, the way the search page searches an area.
  // A region of France has its ISO 3166-2 code: it is searched by the postal codes of its listings' addresses (GET /listings?region=),
  // its area only drawing the map. The others (a coast, a massif, a country) are searched as their area. The full names come first, so
  // that "Provence-Alpes-Côte d'Azur" is not read as Provence.
  // prettier-ignore
  const REGIONS = [
    { words: ['auvergne-rhone-alpes', 'auvergne rhone alpes'], fr: 'Auvergne-Rhône-Alpes', en: 'Auvergne-Rhône-Alpes', code: 'FR-ARA', area: [44.11, 2.06, 46.81, 7.19] },
    { words: ['bourgogne-franche-comte', 'bourgogne franche comte', 'burgundy'], fr: 'Bourgogne-Franche-Comté', en: 'Burgundy-Franche-Comté', code: 'FR-BFC', area: [46.15, 2.85, 48.4, 7.15] },
    { words: ['centre-val de loire', 'centre val de loire', 'loire valley'], fr: 'Centre-Val de Loire', en: 'Centre-Val de Loire', code: 'FR-CVL', area: [46.35, 0.05, 48.94, 3.13] },
    { words: ['grand est', 'grand-est'], fr: 'Grand Est', en: 'Grand Est', code: 'FR-GES', area: [47.42, 3.38, 50.17, 8.24] },
    { words: ['hauts-de-france', 'hauts de france'], fr: 'Hauts-de-France', en: 'Hauts-de-France', code: 'FR-HDF', area: [48.83, 1.38, 51.09, 4.26] },
    { words: ['ile-de-france', 'ile de france'], fr: 'Île-de-France', en: 'Île-de-France', code: 'FR-IDF', area: [48.1, 1.45, 49.25, 3.56] },
    { words: ['nouvelle-aquitaine', 'nouvelle aquitaine'], fr: 'Nouvelle-Aquitaine', en: 'Nouvelle-Aquitaine', code: 'FR-NAQ', area: [42.75, -1.8, 47.2, 2.62] },
    { words: ['occitanie'], fr: 'Occitanie', en: 'Occitanie', code: 'FR-OCC', area: [42.3, -0.35, 45.05, 4.85] },
    { words: ['pays de la loire'], fr: 'Pays de la Loire', en: 'Pays de la Loire', code: 'FR-PDL', area: [46.27, -2.56, 48.57, 0.92] },
    { words: ["provence-alpes-cote d'azur", "provence alpes cote d'azur", 'paca'], fr: "Provence-Alpes-Côte d'Azur", en: "Provence-Alpes-Côte d'Azur", code: 'FR-PAC', area: [42.98, 4.23, 45.13, 7.72] },
    { words: ['bretagne', 'brittany'], fr: 'Bretagne', en: 'Brittany', code: 'FR-BRE', area: [47.2, -5.2, 48.95, -1.0] },
    { words: ['normandie', 'normandy'], fr: 'Normandie', en: 'Normandy', code: 'FR-NOR', area: [48.15, -1.95, 50.1, 1.8] },
    {
      words: ["cote d'azur", 'french riviera', 'riviera'],
      fr: "Côte d'Azur",
      en: 'French Riviera',
      area: [43.0, 6.5, 44.0, 7.75],
    },
    { words: ['provence'], fr: 'Provence', en: 'Provence', area: [43.0, 4.2, 44.5, 7.0] },
    { words: ['alpes', 'alps'], fr: 'Alpes', en: 'Alps', area: [44.0, 5.5, 46.5, 7.8] },
    { words: ['pyrenees'], fr: 'Pyrénées', en: 'Pyrenees', area: [42.3, -1.8, 43.4, 3.2] },
    {
      words: ['pays basque', 'basque country'],
      fr: 'Pays basque',
      en: 'Basque Country',
      area: [42.9, -1.8, 43.6, -0.9],
    },
    { words: ['corse', 'corsica'], fr: 'Corse', en: 'Corsica', code: 'FR-20R', area: [41.3, 8.5, 43.1, 9.6] },
    { words: ['alsace'], fr: 'Alsace', en: 'Alsace', area: [47.4, 6.8, 49.1, 8.3] },
    { words: ['perigord'], fr: 'Périgord', en: 'Périgord', code: 'FR-24', area: [44.57, -0.04, 45.72, 1.45] },
    { words: ['guadeloupe'], fr: 'Guadeloupe', en: 'Guadeloupe', code: 'FR-971', area: [15.83, -61.81, 16.52, -61.0] },
    { words: ['martinique'], fr: 'Martinique', en: 'Martinique', code: 'FR-972', area: [14.38, -61.24, 14.88, -60.8] },
    { words: ['guyane', 'french guiana'], fr: 'Guyane', en: 'French Guiana', code: 'FR-973', area: [2.11, -54.6, 5.75, -51.63] },
    { words: ['la reunion', 'reunion'], fr: 'La Réunion', en: 'Réunion', code: 'FR-974', area: [-21.39, 55.21, -20.87, 55.84] },
    { words: ['mayotte'], fr: 'Mayotte', en: 'Mayotte', code: 'FR-976', area: [-13.0, 45.01, -12.63, 45.31] },
    { words: ['portugal'], fr: 'Portugal', en: 'Portugal', area: [36.9, -9.6, 42.2, -6.2] },
    { words: ['espagne', 'spain'], fr: 'Espagne', en: 'Spain', area: [36.0, -9.3, 43.8, 3.3] },
    { words: ['italie', 'italy'], fr: 'Italie', en: 'Italy', area: [36.6, 6.6, 47.1, 18.5] },
    { words: ['france'], fr: 'France', en: 'France', area: [41.3, -5.2, 51.1, 9.6] },
  ];

  // Towns found even written without a capital; any other is read from its capital after "à", "in"…
  const TOWNS = [
    'Paris', 'Lyon', 'Marseille', 'Bordeaux', 'Nantes', 'Lille', 'Toulouse', 'Nice', 'Montpellier', 'Strasbourg', 'Rennes',
    'Brest', 'Quimper', 'Douarnenez', 'Saint-Malo', 'Vannes', 'Lorient', 'Quiberon', 'Biarritz', 'Bayonne', 'La Rochelle',
    'Annecy', 'Chamonix', 'Grenoble', 'Avignon', 'Arles', 'Aix-en-Provence', 'Cannes', 'Antibes', 'Dijon', 'Tours',
    'Rouen', 'Caen', 'Étretat', 'Deauville', 'Honfleur', 'Colmar', 'Ajaccio', 'Bastia', 'Lisbonne', 'Lisbon', 'Porto',
    'Séville', 'Seville', 'Barcelone', 'Barcelona', 'Madrid', 'Londres', 'London', 'Rome', 'Bruxelles', 'Brussels',
    'Genève', 'Geneva', 'Amsterdam', 'Berlin',
  ]; // prettier-ignore

  // The départements of France, by their number and their name: searched by the postal codes of their listings' addresses, as a
  // region (GET /listings?region=FR-29), their area only drawing the map. The overseas ones are the overseas regions above.
  // prettier-ignore
  const DEPARTEMENTS = [
    ['01', 'Ain', 45.61, 4.73, 46.51, 6.17],
    ['02', 'Aisne', 48.84, 2.96, 50.07, 4.26],
    ['03', 'Allier', 45.93, 2.28, 46.8, 4.0],
    ['04', 'Alpes-de-Haute-Provence', 43.67, 5.5, 44.66, 6.96],
    ['05', 'Hautes-Alpes', 44.19, 5.42, 45.13, 7.08],
    ['06', 'Alpes-Maritimes', 43.48, 6.64, 44.36, 7.72],
    ['07', 'Ardèche', 44.26, 3.86, 45.37, 4.89],
    ['08', 'Ardennes', 49.23, 4.03, 50.16, 5.39],
    ['09', 'Ariège', 42.57, 0.83, 43.32, 2.18],
    ['10', 'Aube', 47.92, 3.39, 48.71, 4.86],
    ['11', 'Aude', 42.65, 1.69, 43.45, 3.24],
    ['12', 'Aveyron', 43.69, 1.84, 44.94, 3.45],
    ['13', 'Bouches-du-Rhône', 43.16, 4.23, 43.92, 5.8],
    ['14', 'Calvados', 48.75, -1.16, 49.43, 0.45],
    ['15', 'Cantal', 44.62, 2.06, 45.48, 3.36],
    ['16', 'Charente', 45.19, -0.46, 46.14, 0.94],
    ['17', 'Charente-Maritime', 45.09, -1.56, 46.37, 0.01],
    ['18', 'Cher', 46.42, 1.78, 47.63, 3.08],
    ['19', 'Corrèze', 44.92, 1.23, 45.76, 2.53],
    ['21', 'Côte-d\'Or', 46.9, 4.07, 48.03, 5.52],
    ['22', 'Côtes-d\'Armor', 48.03, -3.66, 48.87, -1.91],
    ['23', 'Creuse', 45.66, 1.37, 46.45, 2.61],
    ['24', 'Dordogne', 44.58, -0.04, 45.71, 1.45],
    ['25', 'Doubs', 46.55, 5.7, 47.56, 7.06],
    ['26', 'Drôme', 44.12, 4.65, 45.34, 5.83],
    ['27', 'Eure', 48.67, 0.3, 49.48, 1.8],
    ['28', 'Eure-et-Loir', 47.95, 0.77, 48.94, 1.99],
    ['29', 'Finistère', 47.76, -5.1, 48.73, -3.39],
    ['2A', 'Corse-du-Sud', 41.37, 8.55, 42.38, 9.41],
    ['2B', 'Haute-Corse', 41.83, 8.57, 43.01, 9.56],
    ['30', 'Gard', 43.46, 3.26, 44.46, 4.84],
    ['31', 'Haute-Garonne', 42.69, 0.44, 43.92, 2.05],
    ['32', 'Gers', 43.31, -0.28, 44.08, 1.2],
    ['33', 'Gironde', 44.19, -1.26, 45.56, 0.32],
    ['34', 'Hérault', 43.21, 2.55, 43.97, 4.19],
    ['35', 'Ille-et-Vilaine', 47.63, -2.29, 48.7, -1.02],
    ['36', 'Indre', 46.35, 0.87, 47.28, 2.2],
    ['37', 'Indre-et-Loire', 46.74, 0.05, 47.71, 1.37],
    ['38', 'Isère', 44.7, 4.74, 45.88, 6.36],
    ['39', 'Jura', 46.26, 5.26, 47.3, 6.21],
    ['40', 'Landes', 43.49, -1.52, 44.53, 0.14],
    ['41', 'Loir-et-Cher', 47.19, 0.58, 48.13, 2.25],
    ['42', 'Loire', 45.23, 3.69, 46.28, 4.76],
    ['43', 'Haute-Loire', 44.74, 3.1, 45.43, 4.49],
    ['44', 'Loire-Atlantique', 46.86, -2.56, 47.83, -0.95],
    ['45', 'Loiret', 47.48, 1.51, 48.34, 3.13],
    ['46', 'Lot', 44.2, 0.98, 45.05, 2.21],
    ['47', 'Lot-et-Garonne', 43.98, -0.14, 44.76, 1.08],
    ['48', 'Lozère', 44.11, 2.98, 44.97, 4.0],
    ['49', 'Maine-et-Loire', 46.98, -1.34, 47.81, 0.23],
    ['50', 'Manche', 48.46, -1.95, 49.73, -0.74],
    ['51', 'Marne', 48.52, 3.4, 49.41, 5.04],
    ['52', 'Haute-Marne', 47.58, 4.64, 48.69, 5.89],
    ['53', 'Mayenne', 47.73, -1.24, 48.56, -0.05],
    ['54', 'Meurthe-et-Moselle', 48.35, 5.46, 49.56, 7.12],
    ['55', 'Meuse', 48.42, 4.89, 49.62, 5.85],
    ['56', 'Morbihan', 47.28, -3.73, 48.2, -2.04],
    ['57', 'Moselle', 48.53, 5.89, 49.51, 7.64],
    ['58', 'Nièvre', 46.65, 2.85, 47.59, 4.23],
    ['59', 'Nord', 49.97, 2.07, 51.09, 4.23],
    ['60', 'Oise', 49.06, 1.69, 49.76, 3.16],
    ['61', 'Orne', 48.18, -0.86, 48.97, 0.97],
    ['62', 'Pas-de-Calais', 50.04, 1.56, 51.01, 3.19],
    ['63', 'Puy-de-Dôme', 45.29, 2.39, 46.25, 3.98],
    ['64', 'Pyrénées-Atlantiques', 42.78, -1.79, 43.6, 0.03],
    ['65', 'Hautes-Pyrénées', 42.67, -0.33, 43.61, 0.65],
    ['66', 'Pyrénées-Orientales', 42.33, 1.73, 42.92, 3.17],
    ['67', 'Bas-Rhin', 48.12, 6.96, 49.07, 8.23],
    ['68', 'Haut-Rhin', 47.42, 6.85, 48.31, 7.62],
    ['69', 'Rhône', 45.45, 4.25, 46.3, 5.16],
    ['70', 'Haute-Saône', 47.25, 5.37, 48.02, 6.82],
    ['71', 'Saône-et-Loire', 46.16, 3.63, 47.16, 5.46],
    ['72', 'Sarthe', 47.57, -0.45, 48.48, 0.91],
    ['73', 'Savoie', 45.05, 5.62, 45.94, 7.18],
    ['74', 'Haute-Savoie', 45.68, 5.81, 46.41, 7.04],
    ['75', 'Paris', 48.82, 2.22, 48.9, 2.46],
    ['76', 'Seine-Maritime', 49.25, 0.07, 50.07, 1.79],
    ['77', 'Seine-et-Marne', 48.12, 2.4, 49.12, 3.56],
    ['78', 'Yvelines', 48.44, 1.45, 49.08, 2.23],
    ['79', 'Deux-Sèvres', 45.97, -0.89, 47.11, 0.22],
    ['80', 'Somme', 49.57, 1.38, 50.36, 3.18],
    ['81', 'Tarn', 43.38, 1.54, 44.2, 2.94],
    ['82', 'Tarn-et-Garonne', 43.77, 0.74, 44.39, 1.99],
    ['83', 'Var', 42.98, 5.66, 43.81, 6.93],
    ['84', 'Vaucluse', 43.66, 4.65, 44.42, 5.76],
    ['85', 'Vendée', 46.27, -2.4, 47.08, -0.54],
    ['86', 'Vienne', 46.05, -0.1, 47.18, 1.21],
    ['87', 'Haute-Vienne', 45.44, 0.63, 46.4, 1.9],
    ['88', 'Vosges', 47.81, 5.41, 48.51, 7.2],
    ['89', 'Yonne', 47.31, 2.85, 48.4, 4.34],
    ['90', 'Territoire de Belfort', 47.43, 6.76, 47.82, 7.14],
    ['91', 'Essonne', 48.29, 1.91, 48.78, 2.59],
    ['92', 'Hauts-de-Seine', 48.73, 2.15, 48.95, 2.34],
    ['93', 'Seine-Saint-Denis', 48.81, 2.29, 49.01, 2.59],
    ['94', 'Val-de-Marne', 48.69, 2.31, 48.86, 2.61],
    ['95', 'Val-d\'Oise', 48.91, 1.61, 49.23, 2.59],
  ];
  // A département whose name is also a common word or a town ("pas cher", "en somme", Paris) is found only typed alone in the
  // place field, or by its number, never in a sentence.
  const NOT_IN_A_SENTENCE = new Set([
    'ain',
    'aube',
    'cher',
    'lot',
    'manche',
    'nord',
    'orne',
    'paris',
    'somme',
    'var',
    'vienne',
  ]);
  const DEPTS = DEPARTEMENTS.map(([number, name, s, w, n, e]) => ({
    number,
    name,
    label: `${name} (${number})`,
    word: norm(name),
    code: `FR-${number}`,
    area: [s, w, n, e],
  }));
  /** The département a person typed alone in the place field: its number ("29"), its name ("Finistère") or both, or null. */
  function deptOf(typed) {
    const n = norm(String(typed || '').trim()).replace(/\s+/g, ' ');
    if (!n) return null;
    return (
      DEPTS.find(d => d.number.toLowerCase() === n || norm(d.label) === n) ||
      DEPTS.find(d => d.word === n && !TOWNS.some(t => norm(t) === n)) ||
      null
    );
  }
  // Towns whose name is also a word ("a nice flat", "guided tours"): found only with their capital.
  const CAPITAL_ONLY = new Set(['Nice', 'Tours', 'Porto', 'Arles']);
  const NOT_A_TOWN = new Set([
    ...MONTHS.fr,
    ...MONTHS.en,
    'europe',
    'mer',
    'montagne',
    'campagne',
    'ville',
    'famille',
    'couple',
    'juillet',
    'aout',
  ]);

  // The settings a sentence names (ADR 122), in the API's words: the kind of place, the view, what is nearby. The
  // surroundings ("au bord de la mer", "à la montagne") are a setting only when no town is named: in a town, they say why
  // the person chose it, and keeping them would leave out its homes that do not declare it.
  const SETTING_WORDS = {
    fr: [
      [/vue (sur (la )?)?mer/, 'sea-view'],
      [/vue (sur (la |les )?)?montagnes?/, 'mountain-view'],
      [/vue (sur (le |un )?)?lac/, 'lake-view'],
      [/cabane dans les arbres/, 'treehouse'],
      [/cabane(?! dans les arbres)/, 'cabin'],
      [/chalet/, 'chalet'],
      [/\bferme\b/, 'farm'],
      [/insolite/, 'unusual'],
      [/yourte|\btente\b/, 'yurt-or-tent'],
      [/peniche|bateau/, 'boat'],
      [/chateau|manoir/, 'castle-or-manor'],
      [/pied(s)? dans l'eau|front de mer/, 'beachfront'],
      [/pres (de la |d'une )?plage|proche (de la |d'une )?plage/, 'beach-nearby'],
      [/\bski\b|pistes/, 'ski-slopes-nearby'],
      [/randonnee|rando\b/, 'hiking-nearby'],
      [/vignoble|vignes/, 'vineyard'],
    ],
    en: [
      [/sea view|ocean view/, 'sea-view'],
      [/mountain view/, 'mountain-view'],
      [/lake view/, 'lake-view'],
      [/tree ?house/, 'treehouse'],
      [/cabin/, 'cabin'],
      [/chalet/, 'chalet'],
      [/\bfarm\b/, 'farm'],
      [/unusual|quirky/, 'unusual'],
      [/yurt|\btent\b/, 'yurt-or-tent'],
      [/houseboat|\bboat\b|barge/, 'boat'],
      [/castle|manor/, 'castle-or-manor'],
      [/beachfront|on the beach/, 'beachfront'],
      [/near (the |a )?beach|close to (the |a )?beach/, 'beach-nearby'],
      [/\bski\b|slopes/, 'ski-slopes-nearby'],
      [/hiking|walks\b/, 'hiking-nearby'],
      [/vineyard|vines/, 'vineyard'],
    ],
  };
  const SURROUNDINGS = {
    fr: [
      [/bord de (la )?mer|\bmer\b|\bplage|\bocean|\bcote\b|littoral/, 'seaside'],
      [/montagne/, 'mountains'],
      [/campagne|\bnature\b/, 'countryside'],
      [/bord (d'un |du )?lac/, 'lakeside'],
      [/centre[- ]ville/, 'city-centre'],
      [/\bvillage\b/, 'village'],
      [/\bforet\b/, 'forest'],
      [/\bile\b/, 'island'],
    ],
    en: [
      [/seaside|by the sea|\bsea\b|\bbeach|\bocean|\bcoast/, 'seaside'],
      [/mountains?\b(?! view)/, 'mountains'],
      [/countryside|\brural\b|\bnature\b/, 'countryside'],
      [/lakeside|by the lake|on the lake/, 'lakeside'],
      [/city cent(re|er)|downtown/, 'city-centre'],
      [/\bvillage\b/, 'village'],
      [/forest|woods/, 'forest'],
      [/island/, 'island'],
    ],
  };
  const SETTING_LABELS = {
    fr: {
      seaside: 'Bord de mer', beachfront: 'Front de mer', mountains: 'Montagne', countryside: 'Campagne', village: 'Village',
      'city-centre': 'Centre-ville', forest: 'Forêt', lakeside: 'Bord de lac', island: 'Île', vineyard: 'Vignoble',
      'sea-view': 'Vue mer', 'mountain-view': 'Vue montagne', 'lake-view': 'Vue lac', 'beach-nearby': 'Plage à proximité',
      'ski-slopes-nearby': 'Pistes de ski', 'hiking-nearby': 'Randonnée', unusual: 'Insolite', cabin: 'Cabane',
      treehouse: 'Cabane dans les arbres', 'yurt-or-tent': 'Yourte ou tente', boat: 'Bateau ou péniche', chalet: 'Chalet',
      farm: 'Ferme', 'castle-or-manor': 'Château ou manoir',
    },
    en: {
      seaside: 'Seaside', beachfront: 'Beachfront', mountains: 'Mountains', countryside: 'Countryside', village: 'Village',
      'city-centre': 'City centre', forest: 'Forest', lakeside: 'Lakeside', island: 'Island', vineyard: 'Vineyard',
      'sea-view': 'Sea view', 'mountain-view': 'Mountain view', 'lake-view': 'Lake view', 'beach-nearby': 'Beach nearby',
      'ski-slopes-nearby': 'Ski slopes', 'hiking-nearby': 'Hiking', unusual: 'Unusual', cabin: 'Cabin',
      treehouse: 'Treehouse', 'yurt-or-tent': 'Yurt or tent', boat: 'Boat or barge', chalet: 'Chalet', farm: 'Farm',
      'castle-or-manor': 'Castle or manor',
    },
  }; // prettier-ignore

  // Dates, in UTC so that a day is a day wherever the page runs.
  const DAY = 86400000;
  const parseDay = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) throw new Error(`understand: today must be a YYYY-MM-DD day, not ${JSON.stringify(iso)}`);
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  };
  const isoOf = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (iso, n) => isoOf(parseDay(iso) + n * DAY);
  const nightsBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / DAY);
  /** The next day/month on or after today: this year's, or next year's once it has passed. */
  function nextDay(today, month, day) {
    const t = parseDay(today);
    const y = new Date(t).getUTCFullYear();
    const valid = yy => {
      const d = new Date(Date.UTC(yy, month, day));
      return d.getUTCMonth() === month ? d.getTime() : NaN;
    };
    const first = valid(y);
    if (Number.isNaN(first)) return null;
    return isoOf(first >= t ? first : valid(y + 1));
  }

  const WORDS = {
    fr: {
      night: /(\d+|[a-z]+)\s*nuits?\b/,
      week: /\b(une|1) semaine\b/,
      weeks: /\b(deux|2) semaines\b/,
      weekend: /week-?end/,
      tonight: /ce soir|cette nuit/,
      tomorrow: /\bdemain\b/,
      range: /\bdu\s+(\d{1,2})(?:er)?\s*(?:([a-z]+)\s+)?(?:au|-|a)\s+(\d{1,2})(?:er)?\s+([a-z]+)/,
      dash: /\b(\d{1,2})(?:er)?\s*(?:-|au)\s*(\d{1,2})\s+([a-z]+)/,
      slash: /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\s*(?:-|au|a)\s*(\d{1,2})\/(\d{1,2})/,
      start: /\b(?:le|a partir du|des le|du)\s+(\d{1,2})(?:er)?\s+([a-z]+)/,
      inMonth: /\b(?:en|au mois d[e'])\s*([a-z]+)/,
      guests: /(\d+|[a-z]+)\s*(adultes?|personnes?|voyageurs?|pers\b|amis|enfants?)/g,
      guestsFor:
        /\bpour\s+(\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze)\b(?!\s*(?:nuits?|€|euros?|semaines?))/,
      two: /\ba deux\b|en couple|\bnous deux\b/,
      one: /\bseule?\b|\bsolo\b|une personne/,
      budget: [
        /(?:moins de|max(?:imum)?|jusqu'a|sous|budget(?: de)?|pas plus de)\s*(\d+)\s*(?:€|euros?|eur\b)?/,
        /(\d+)\s*(?:€|euros?)\s*(?:la nuit|par nuit|\/\s*nuit|max)/,
      ],
      pets: /animaux|\bchiens?\b|\bchats?\b|toutou/,
      free: /couch ?surf|gratuit|canape/,
      hotel: /\bhotels?\b/,
      home: /\b(maison|appartement|appart|studio|gite|villa)s?\b/,
      // Read on the sentence as written: the town keeps its capital and its accents.
      places: /(?:^|[\s,])(?:à|a|en|sur|vers|dans|pr[eè]s\s+d(?:e\s|u\s|['’])|autour\s+d(?:e\s|u\s|['’])|aux?)\s*/,
    },
    en: {
      night: /(\d+|[a-z]+)\s*nights?\b/,
      week: /\b(a|one|1) week\b/,
      weeks: /\b(two|2) weeks\b/,
      weekend: /week-?end/,
      tonight: /tonight/,
      tomorrow: /tomorrow/,
      range:
        /\bfrom\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s*(?:(?:of\s+)?([a-z]+)\s+)?(?:to|until|till|-)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?([a-z]+)/,
      dash: /\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to|until|till)\s*(\d{1,2})(?:st|nd|rd|th)?\b/,
      slash: null,
      start:
        /\b(?:on|from|starting)\s+(?:the\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)|([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?)/,
      inMonth: /\bin\s+([a-z]+)/,
      guests: /(\d+|[a-z]+)\s*(adults?|people|persons?|guests?|travell?ers?|friends|kids|children|child)/g,
      guestsFor:
        /\bfor\s+(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\b(?!\s*(?:nights?|€|euros?|weeks?))/,
      two: /as a couple|for two|two of us|\bcouple\b/,
      one: /\balone\b|\bsolo\b|one person|just me/,
      budget: [
        /(?:under|below|less than|max(?:imum)?|up to|no more than|budget(?: of)?)\s*(?:€|eur\s*)?(\d+)/,
        /(?:€\s*(\d+)|(\d+)\s*(?:€|euros?))\s*(?:a night|per night|\/\s*night|max)/,
      ],
      pets: /\bpets?\b|\bdogs?\b|\bcats?\b/,
      free: /couch ?surf|for free|free stay|free hosting/,
      hotel: /\bhotels?\b/,
      home: /\b(house|flat|apartment|cottage|villa)s?\b/,
      places: /(?:^|[\s,])(?:in|at|near|around|to)\s+/,
    },
  };

  /** The ISO 3166-2 code of a region named in either language ("Bretagne", "Brittany"), or null for a place that has none. */
  function regionCode(name) {
    const n = norm(String(name || '').trim());
    const r = REGIONS.find(x => x.words.includes(n) || norm(x.fr) === n || norm(x.en) === n);
    if (r) return r.code || null;
    const d = deptOf(name);
    return d ? d.code : null;
  }

  const areaOf = a => ({ south: String(a[0]), west: String(a[1]), north: String(a[2]), east: String(a[3]) });

  // A département said in a sentence comes after a word of place ("dans le Finistère", "en Haute-Savoie", "in Finistère"), so
  // that "Pays de la Loire" is not the Loire and a word that is also a département's name is not read as one.
  function deptIn(t) {
    for (const d of [...DEPTS].sort((a, b) => b.word.length - a.word.length)) {
      if (NOT_IN_A_SENTENCE.has(d.word)) continue;
      if (new RegExp(`(^|[^a-z])(dans (le|la|les)\\s|dans l'|en\\s|in\\s)${d.word}($|[^a-z-])`).test(t)) return d;
    }
    return null;
  }

  function regionOf(t, lang) {
    const d = deptIn(t);
    if (d) return { region: { region: d.label, area: areaOf(d.area) }, words: [d.word] };
    for (const r of REGIONS)
      for (const w of r.words)
        if (new RegExp(`(^|[^a-z])${w}($|[^a-z])`).test(t)) {
          const region = { region: r[lang], area: areaOf(r.area) };
          // A town said beside the region is the place; the region is only where it is.
          return { region, words: r.words };
        }
    return { region: null, words: [] };
  }

  // The towns a sentence names, in the order it names them ("Lisbonne ou Porto"), five at most as the search takes them:
  // the known towns wherever they stand, else the one name said after a word of place.
  function townsOf(text, t, lang, known, regionWords) {
    const found = [];
    for (const town of known) {
      const m = CAPITAL_ONLY.has(town)
        ? new RegExp(`(^|[^\\p{L}])${town}($|[^\\p{L}])`, 'u').exec(text)
        : new RegExp(`(^|[^a-z])${norm(town).replace(/[-]/g, '[- ]')}($|[^a-z])`).exec(t);
      if (m) found.push({ town, at: m.index + m[1].length, end: m.index + m[0].length - m[2].length });
    }
    const towns = found
      .filter(a => !found.some(b => b !== a && b.at <= a.at && b.end >= a.end && b.end - b.at > a.end - a.at))
      .sort((a, b) => a.at - b.at)
      .map(f => f.town)
      .filter((town, i, all) => all.indexOf(town) === i)
      .slice(0, 5);
    if (towns.length) return towns;
    const town = townOf(text, lang, regionWords);
    return town ? [town] : [];
  }

  function townOf(text, lang, regionWords) {
    const re = new RegExp(
      `${WORDS[lang].places.source}([A-ZÀ-Ý][\\wÀ-ÿ'’-]+(?:[ -](?:sur|en|les|la|le|de|du|d')?[ -]?[A-ZÀ-Ý][\\wÀ-ÿ'’-]+)*)`,
      'u',
    );
    const m = text.match(re);
    if (!m) return null;
    const name = m[1].replace(/[’]/g, "'");
    const n = norm(name);
    // The first word of a region said whole ("Pays" of "Pays de la Loire") is not a town either.
    if (
      NOT_A_TOWN.has(n) ||
      regionWords.some(w => w === n || w.startsWith(`${n} `)) ||
      REGIONS.some(r => r.words.includes(n))
    )
      return null;
    return name;
  }

  // How far around the town: the kilometres said, rounded up to a radius the search page offers, or 50 km for "autour de",
  // "près de", "around", "near".
  const RADII = [20, 50, 100];
  function radiusOf(t, lang) {
    const km = t.match(/(\d+)\s*(?:km|kilom)/);
    if (km) return String(RADII.find(r => r >= Number(km[1])) || 100);
    const near = lang === 'fr' ? /\b(autour|pres|environs|alentours)\b/ : /\b(around|near|nearby|within)\b/;
    return near.test(t) ? '50' : null;
  }

  function guestsOf(t, lang) {
    const W = WORDS[lang];
    let total = 0;
    for (const m of t.matchAll(W.guests)) {
      const n = numberOf(lang, m[1]);
      if (n > 0) total += n;
    }
    if (total) return total;
    const f = t.match(W.guestsFor);
    if (f && numberOf(lang, f[1]) > 0) return numberOf(lang, f[1]);
    if (W.two.test(t)) return 2;
    if (W.one.test(t)) return 1;
    return null;
  }

  function budgetOf(t, lang) {
    for (const re of WORDS[lang].budget) {
      const m = t.match(re);
      if (m) {
        const n = Number(m.slice(1).find(Boolean));
        if (n > 0) return n;
      }
    }
    return null;
  }

  function nightsSaid(t, lang) {
    const W = WORDS[lang];
    if (W.weeks.test(t)) return 14;
    if (W.week.test(t)) return 7;
    const n = t.match(W.night);
    if (n) {
      const v = numberOf(lang, n[1]);
      if (v > 0 && v < 100) return v;
    }
    return null;
  }

  function datesOf(t, lang, today) {
    const W = WORDS[lang];
    const nights = nightsSaid(t, lang);
    const pair = (m1, d1, m2, d2) => {
      const checkIn = nextDay(today, m1, d1);
      if (!checkIn) return null;
      let checkOut = nextDay(checkIn, m2, d2);
      if (!checkOut || checkOut === checkIn) return null;
      return { checkIn, checkOut, nights: nightsBetween(checkIn, checkOut) };
    };
    // "du 10 au 17 juillet", "du 28 juin au 3 juillet", "from the 10th to the 17th of July"
    let m = t.match(W.range);
    if (m) {
      const m2 = monthOf(lang, m[4]);
      const m1 = m[2] ? monthOf(lang, m[2]) : m2;
      if (m1 >= 0 && m2 >= 0) {
        const p = pair(m1, +m[1], m2, +m[3]);
        if (p) return p;
      }
    }
    // "10-17 juillet", "July 10-17"
    m = t.match(W.dash);
    if (m) {
      const [d1, d2, mo] = lang === 'fr' ? [+m[1], +m[2], monthOf(lang, m[3])] : [+m[2], +m[3], monthOf(lang, m[1])];
      if (mo >= 0) {
        const p = pair(mo, d1, mo, d2);
        if (p) return p;
      }
    }
    // "10/07 au 17/07"
    if (W.slash) {
      m = t.match(W.slash);
      if (m) {
        const p = pair(+m[2] - 1, +m[1], +m[4] - 1, +m[3]);
        if (p) return p;
      }
    }
    // A day to start from, and the nights said: "le 14 juillet pour une semaine", "from July 14th for 3 nights"
    m = t.match(W.start);
    if (m) {
      const day = +(m[1] || m[4]);
      const mo = monthOf(lang, m[2] || m[3]);
      if (mo >= 0 && day > 0) {
        const checkIn = nextDay(today, mo, day);
        if (checkIn && nights) return { checkIn, checkOut: addDays(checkIn, nights), nights };
        if (checkIn) return { checkIn, checkOut: null, nights: null, loose: true };
      }
    }
    // Tonight, tomorrow, this weekend: from today.
    if (W.tonight.test(t)) return { checkIn: today, checkOut: addDays(today, nights || 1), nights: nights || 1 };
    if (W.tomorrow.test(t)) {
      const checkIn = addDays(today, 1);
      return { checkIn, checkOut: addDays(checkIn, nights || 1), nights: nights || 1 };
    }
    if (W.weekend.test(t)) {
      // Friday to Sunday; on a Saturday, the rest of this one; on a Sunday, the next one.
      const dow = new Date(parseDay(today)).getUTCDay();
      const checkIn = dow === 6 ? today : addDays(today, (5 - dow + 7) % 7);
      return { checkIn, checkOut: addDays(checkIn, dow === 6 ? 1 : 2), nights: dow === 6 ? 1 : 2 };
    }
    // A month and nights, no day: the dates are left to the person, and said as loose.
    const said = [...t.matchAll(new RegExp(W.inMonth.source, 'g'))].map(x => monthOf(lang, x[1])).find(i => i >= 0);
    const month = said !== undefined ? said : MONTHS[lang].findIndex(x => new RegExp(`\\b${x}\\b`).test(t));
    if (month >= 0 || nights)
      return { checkIn: null, checkOut: null, nights, month: month >= 0 ? month : null, loose: true };
    return null;
  }

  /**
   * The criteria a sentence says. `today` is the day to read "ce week-end" and "le 10 juillet" from (YYYY-MM-DD); `towns` adds
   * town names to find even written in lower case. Every field the sentence does not say is null (or false, or empty).
   */
  function understand(text, { lang = 'fr', today, towns = [] } = {}) {
    if (!WORDS[lang]) throw new Error(`understand: no words for the language ${lang}`);
    parseDay(today);
    const t = norm(text || '');
    const W = WORDS[lang];
    const { region, words } = regionOf(t, lang);
    const named = townsOf(text || '', t, lang, [...towns, ...TOWNS], words);
    const town = named.length ? named.join(', ') : null;
    const settings = [];
    for (const [re, name] of SETTING_WORDS[lang]) if (re.test(t) && !settings.includes(name)) settings.push(name);
    if (!town)
      for (const [re, name] of SURROUNDINGS[lang]) {
        if (!re.test(t) || settings.includes(name)) continue;
        // "vue mer" says the view, not the seaside; "chalet à la montagne" keeps both.
        if (
          name === 'seaside' &&
          (settings.includes('sea-view') || settings.includes('beachfront') || settings.includes('beach-nearby')) &&
          !/bord de (la )?mer|seaside|by the sea/.test(t)
        )
          continue;
        settings.push(name);
      }
    const dates = datesOf(t, lang, today);
    return {
      city: town,
      region: town ? null : region && region.region,
      area: town ? null : region && region.area,
      radius: town ? radiusOf(t, lang) : null,
      checkIn: dates && dates.checkIn,
      checkOut: dates && dates.checkOut,
      nights: dates ? dates.nights : nightsSaid(t, lang),
      month: dates && dates.month !== undefined ? dates.month : null,
      guests: guestsOf(t, lang),
      maxPrice: budgetOf(t, lang),
      pets: W.pets.test(t),
      free: W.free.test(t),
      kind: W.hotel.test(t) ? 'hotels' : W.home.test(t) ? 'homes' : null,
      settings,
    };
  }

  const LABELS = {
    fr: {
      locale: 'fr-FR', guest: ['{n} voyageur', '{n} voyageurs'], night: ['{n} nuit', '{n} nuits'], max: '{p} max la nuit',
      pets: 'Animaux acceptés', free: 'Accueil gratuit', hotels: "Chambres d'hôtel", from: 'à partir du {d}', anywhere: 'Partout',
      monthIn: 'en {m}', datesTbd: 'dates à choisir',
    },
    en: {
      locale: 'en-GB', guest: ['{n} guest', '{n} guests'], night: ['{n} night', '{n} nights'], max: '{p} max a night',
      pets: 'Pets welcome', free: 'Free stay', hotels: 'Hotel rooms', from: 'from {d}', anywhere: 'Anywhere',
      monthIn: 'in {m}', datesTbd: 'dates to choose',
    },
  }; // prettier-ignore
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const plural = (pair, n) => fill(n > 1 ? pair[1] : pair[0], { n });

  /** A day in figures as French writes it, « 10/07/2027 » (ADR 185). */
  const figures = iso =>
    new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(parseDay(iso)),
    );

  /** A stay's dates as a person reads them: « 10/07/2027 – 17/07/2027 » in French, in figures (ADR 185); "10 – 17 Jul". */
  function datesLabel(checkIn, checkOut, lang) {
    const L = LABELS[lang];
    if (lang === 'fr')
      return checkOut ? `${figures(checkIn)} – ${figures(checkOut)}` : fill(L.from, { d: figures(checkIn) });
    const d = iso => new Date(parseDay(iso));
    const day = iso => new Intl.DateTimeFormat(L.locale, { day: 'numeric', timeZone: 'UTC' }).format(d(iso));
    const dm = iso =>
      new Intl.DateTimeFormat(L.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d(iso));
    if (!checkOut) return fill(L.from, { d: dm(checkIn) });
    const sameMonth = checkIn.slice(0, 7) === checkOut.slice(0, 7);
    return sameMonth ? `${day(checkIn)}–${dm(checkOut)}` : `${dm(checkIn)} – ${dm(checkOut)}`;
  }

  /** What was read, as chips: one per criterion, each with the field it stands for, in the order a search form asks. */
  function chips(q, lang = 'fr') {
    const L = LABELS[lang];
    const out = [];
    if (q.city) out.push({ field: 'place', text: q.radius ? `${q.city} · ${q.radius} km` : q.city });
    else if (q.region) out.push({ field: 'place', text: q.region });
    if (q.checkIn) {
      const nights = q.checkOut ? nightsBetween(q.checkIn, q.checkOut) : 0;
      out.push({ field: 'dates', text: datesLabel(q.checkIn, q.checkOut, lang) + (nights ? ` · ${plural(L.night, nights)}` : '') });
    } else if (q.nights || q.month !== null) {
      const month = q.month !== null && q.month !== undefined
        ? fill(L.monthIn, { m: new Intl.DateTimeFormat(L.locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, q.month, 1))) })
        : '';
      out.push({ field: 'dates', loose: true, text: [q.nights ? plural(L.night, q.nights) : '', month, L.datesTbd].filter(Boolean).join(' · ') });
    } // prettier-ignore
    if (q.guests) out.push({ field: 'guests', text: plural(L.guest, q.guests) });
    if (q.maxPrice) {
      const p = new Intl.NumberFormat(L.locale, {
        style: 'currency',
        currency: 'EUR',
        maximumFractionDigits: 0,
      }).format(q.maxPrice);
      out.push({ field: 'maxPrice', text: fill(L.max, { p }) });
    }
    if (q.kind === 'hotels') out.push({ field: 'kind', text: L.hotels });
    if (q.pets) out.push({ field: 'pets', text: L.pets });
    if (q.free) out.push({ field: 'free', text: L.free });
    for (const s of q.settings) out.push({ field: `setting:${s}`, text: SETTING_LABELS[lang][s] || s });
    return out;
  }

  // The whole map: a sentence that names no place is searched everywhere, as the search page searches an area.
  const WORLD = { south: '-85', west: '-180', north: '85', east: '180' };

  /**
   * The search page's address for the criteria: its own parameters, the ones the page would write itself. A month and its
   * nights, with no day, are searched as flexible dates: the month, from `today` when it is this one, and the nights.
   */
  function searchQuery(q, { today } = {}) {
    const p = new URLSearchParams();
    // A region of France is said by its name, and searched by its code: the search page reads one from the other.
    const coded = !q.city && q.region && regionCode(q.region);
    if (q.city) p.set('city', q.city);
    else if (!coded) for (const [k, v] of Object.entries(q.area || WORLD)) p.set(k, v);
    if (!q.city && q.region) p.set('region', q.region);
    if (q.city && q.radius) p.set('radius', q.radius);
    if (q.checkIn && q.checkOut) {
      p.set('checkIn', q.checkIn);
      p.set('checkOut', q.checkOut);
    } else if (today && q.month !== null && q.month !== undefined && q.nights) {
      const t = parseDay(today);
      // This month is searched from today; another, from its first day, this year's or next year's.
      const from = new Date(t).getUTCMonth() === q.month ? t : parseDay(nextDay(today, q.month, 1));
      const to = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth() + 1, 1);
      if ((to - from) / DAY >= q.nights) {
        p.set('from', isoOf(from));
        p.set('to', isoOf(to));
        p.set('nights', String(q.nights));
      }
    }
    p.set('guests', String(q.guests || 2));
    if (q.maxPrice) p.set('maxPrice', String(q.maxPrice));
    if (q.pets) p.set('pets', 'true');
    if (q.free) p.set('free', 'true');
    if (q.settings.length) p.set('settings', q.settings.join(','));
    if (q.kind && q.kind !== 'all') p.set('kind', q.kind);
    return p.toString();
  }

  // The fill-in sentence of the home page: each blank's words, and the whole sentence, for a person or an assistant.
  const REGION_IN = {
    fr: { "Côte d'Azur": "sur la Côte d'Azur", Alpes: 'dans les Alpes', Pyrénées: 'dans les Pyrénées', 'Pays basque': 'au Pays basque', Portugal: 'au Portugal' },
    en: { Alps: 'in the Alps', Pyrenees: 'in the Pyrenees', 'Basque Country': 'in the Basque Country', 'French Riviera': 'on the French Riviera' },
  }; // prettier-ignore

  /** How a sentence says it is in a region: "en Bretagne", "dans les Alpes", "dans le département Finistère (29)". */
  function regionIn(region, lang = 'fr') {
    if (REGION_IN[lang][region]) return REGION_IN[lang][region];
    if (DEPTS.some(d => d.label === region)) return fill(BLANKS[lang].inDept, { p: region });
    return fill(BLANKS[lang].in, { p: region });
  }

  /** The regions and départements whose name or number starts with what is typed, for the place field to suggest. */
  function areasLike(typed, lang = 'fr', limit = 3) {
    const n = norm(String(typed || '').trim());
    if (!n) return [];
    const regions = REGIONS.filter(
      r => r.code && (norm(r[lang]).startsWith(n) || r.words.some(w => w.startsWith(n))),
    ).map(r => r[lang]);
    const depts = DEPTS.filter(
      d => d.number.toLowerCase().startsWith(n) || d.word.startsWith(n) || d.word.includes(`-${n}`),
    ).map(d => d.label);
    return [...regions, ...depts].slice(0, limit);
  }

  /** A place a person names in the place blank: one of the regions, searched as its area, or a town. */
  function placeOf(name, lang = 'fr') {
    const n = norm((name || '').trim());
    if (!n) return { city: null, region: null, area: null, radius: null };
    const r = REGIONS.find(x => x.words.includes(n) || norm(x[lang]) === n);
    if (r) return { city: null, region: r[lang], area: areaOf(r.area), radius: null };
    const d = deptOf(name);
    if (d) return { city: null, region: d.label, area: areaOf(d.area), radius: null };
    const known = TOWNS.find(t => norm(t) === n);
    if (known) return { city: known, region: null, area: null, radius: null };
    // Several towns, or one with a distance around it: "Lisbonne, Porto", "autour d'Annecy", "within 30 km of Lyon".
    if (/[,\d]/.test(n) || n.split(/\s+/).length > 1) {
      const said = understand(name, { lang, today: '2000-01-01' });
      if (said.city) return { city: said.city, region: null, area: null, radius: said.radius };
    }
    return { city: name.trim().replace(/^./, c => c.toUpperCase()), region: null, area: null, radius: null };
  }

  /** Every place the place blank proposes: the towns, then the regions, in the page's language. */
  const placeNames = lang => [...new Set([...TOWNS.filter(t => lang === 'en' || !/^(Lisbon|Seville|Barcelona|London|Brussels|Geneva)$/.test(t)), ...REGIONS.map(r => r[lang])])]; // prettier-ignore

  const BLANKS = {
    fr: {
      kinds: { all: 'un logement', homes: 'une maison ou un appartement', hotels: "une chambre d'hôtel", free: 'un accueil gratuit' },
      where: 'où ?', at: 'à {p}', in: 'en {p}', inDept: 'dans le département {p}', when: 'quand ?', anyPrice: 'à tout prix', max: 'à {p} max la nuit',
      span: 'du {a} au {b}', looseMonth: 'en {m}', around: 'à {km} km autour de {p}', or: 'ou',
      lead: 'Je cherche', for: 'pour',
    },
    en: {
      kinds: { all: 'a place to stay', homes: 'a house or a flat', hotels: 'a hotel room', free: 'a free stay' },
      where: 'where?', at: 'in {p}', in: 'in {p}', inDept: 'in {p}', when: 'when?', anyPrice: 'at any price', max: 'at {p} max a night',
      span: 'from {a} to {b}', looseMonth: 'in {m}', around: 'within {km} km of {p}', or: 'or',
      lead: "I'm looking for", for: 'for',
    },
  }; // prettier-ignore

  /** The kind blank's value for the criteria: a free stay, a hotel room, a home, or any of them. */
  const kindOf = q => (q.free ? 'free' : q.kind === 'hotels' ? 'hotels' : q.kind === 'homes' ? 'homes' : 'all');

  /** Each blank's words for the criteria, and whether it is still empty (a question) or loose (a month, no day). */
  function blanks(q, lang = 'fr') {
    const B = BLANKS[lang];
    const L = LABELS[lang];
    const fmt = (iso, opts) =>
      new Intl.DateTimeFormat(L.locale, { ...opts, timeZone: 'UTC' }).format(new Date(parseDay(iso)));
    // Several towns are said one or the other; a radius, around them ("autour d'Annecy").
    const elide = (words, p) => (/^[aeiouyàâéèêëîïôûh]/i.test(p) ? words.replace('de {p}', "d'{p}") : words);
    const towns = q.city && q.city.split(/\s*,\s*/).join(` ${B.or} `);
    const place = q.city
      ? { text: q.radius ? fill(elide(B.around, towns), { km: q.radius, p: towns }) : fill(B.at, { p: towns }) }
      : q.region
        ? { text: regionIn(q.region, lang) }
        : { text: B.where, empty: true };
    let dates = { text: B.when, empty: true };
    if (q.checkIn && q.checkOut) {
      const same = q.checkIn.slice(0, 7) === q.checkOut.slice(0, 7);
      const a =
        lang === 'fr'
          ? figures(q.checkIn)
          : same
            ? fmt(q.checkIn, { day: 'numeric' })
            : fmt(q.checkIn, { day: 'numeric', month: 'short' });
      const b = lang === 'fr' ? figures(q.checkOut) : fmt(q.checkOut, { day: 'numeric', month: 'short' });
      dates = { text: fill(B.span, { a, b }) };
    } else if (q.month !== null && q.month !== undefined) {
      const m = new Intl.DateTimeFormat(L.locale, { month: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2000, q.month, 1)),
      );
      dates = {
        text: fill(B.looseMonth, { m }) + (q.nights ? ` (${plural(L.night, q.nights)})` : ''),
        loose: true,
      };
    } else if (q.nights) dates = { text: `(${plural(L.night, q.nights)})`, loose: true };
    const p =
      q.maxPrice &&
      new Intl.NumberFormat(L.locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(
        q.maxPrice,
      );
    return {
      kind: { text: B.kinds[kindOf(q)] },
      place,
      dates,
      guests: { text: plural(L.guest, q.guests || 2) },
      budget: q.maxPrice ? { text: fill(B.max, { p }) } : { text: B.anyPrice, empty: true },
      extras: chips(q, lang).filter(c => c.field === 'pets' || c.field.startsWith('setting:')),
    };
  }

  /** The sentence the blanks say, as a person would send it to an assistant; the questions left empty are left out. */
  function sentence(q, lang = 'fr') {
    const B = BLANKS[lang];
    const b = blanks(q, lang);
    const parts = [B.lead, b.kind.text];
    if (!b.place.empty) parts.push(b.place.text);
    if (!b.dates.empty) parts.push(b.dates.text);
    parts.push(`${B.for} ${b.guests.text}`);
    let out = parts.join(' ');
    if (!b.budget.empty) out += `, ${b.budget.text}`;
    if (b.extras.length) out += `, ${b.extras.map(x => x.text.toLowerCase()).join(', ')}`;
    return `${out}.`.replace(/[  ]/g, ' ');
  }

  root.AkosteUnderstand = {
    understand,
    chips,
    searchQuery,
    nightsBetween,
    addDays,
    placeOf,
    regionCode,
    regionIn,
    areasLike,
    placeNames,
    blanks,
    sentence,
    kindOf,
  };
})(typeof window !== 'undefined' ? window : globalThis);
