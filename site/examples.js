// The example listings of the pre-launch site, one source for the home page and the listing's page. While no API is
// configured, api.js answers the reads from here (the search, a listing, its price, its nights, its reviews), so that
// the pages work on the examples; every command answers PreLaunch. Marked as examples wherever they are shown.
window.OPENSTAY_EXAMPLES = (() => {
  const L = [
    {
      id: 'ex-1',
      t: 'Maison de pêcheur, vue sur le port',
      te: "Fisherman's house, harbour view",
      c: 'Douarnenez, Finistère',
      city: 'Douarnenez',
      s: 'sea',
      r: 4.9,
      n: 42,
      p: 110,
      clean: 40,
      tax: 1.5,
      cap: 6,
      tags: ['pets'],
      min: 2,
      max: 21,
      mode: 'instant',
      policy: 'flexible',
      am: ['wifi', 'kitchen', 'parking', 'garden', 'washer'],
      rules: { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
      d: "Une maison de 1900 au bord du port, deux chambres, un jardin clos et une table dehors pour les soirs d'été. Le marché est à cinq minutes à pied.",
      de: 'A house from 1900 on the harbour, two bedrooms, a walled garden and a table outside for summer evenings. The market is five minutes on foot.',
    },
    {
      id: 'ex-2',
      t: 'Appartement lumineux, quartier Bouffay',
      te: 'Bright flat, Bouffay quarter',
      c: 'Nantes',
      city: 'Nantes',
      s: 'city',
      r: 4.9,
      n: 31,
      p: 95,
      clean: 25,
      tax: 1.1,
      cap: 4,
      tags: ['long'],
      min: 1,
      max: 14,
      mode: 'instant',
      policy: 'flexible',
      am: ['wifi', 'kitchen', 'washer', 'elevator', 'workspace'],
      rules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      d: "Deux pièces au deuxième étage d'un immeuble du vieux Nantes, cuisine équipée, bureau sous la fenêtre. Tram à cent mètres.",
      de: 'Two rooms on the second floor of a building in old Nantes, fitted kitchen, a desk under the window. Tram a hundred metres away.',
    },
    {
      id: 'ex-3',
      t: 'Chalet au bout de la piste',
      te: 'Chalet at the end of the slope',
      c: 'Samoëns, Haute-Savoie',
      city: 'Samoëns',
      s: 'mount',
      r: 4.8,
      n: 57,
      p: 160,
      clean: 60,
      tax: 2.2,
      cap: 8,
      tags: ['pets'],
      min: 3,
      max: 21,
      mode: 'request',
      policy: 'strict',
      am: ['wifi', 'kitchen', 'parking', 'heating', 'tv'],
      rules: { pets: true, smoking: false, events: false, checkInFrom: '17:00', checkOutBefore: '10:00' },
      d: "Un chalet de quatre chambres, skis aux pieds l'hiver, départ de randonnées l'été. Poêle à bois, grande table, local à skis.",
      de: 'A four-bedroom chalet, ski-in ski-out in winter, hikes from the door in summer. Wood stove, big table, ski room.',
    },
    {
      id: 'ex-4',
      t: 'Chambre chez Anne et Marc',
      te: "Room at Anne and Marc's",
      c: 'Uzès, Gard',
      city: 'Uzès',
      s: 'field',
      r: 5.0,
      n: 12,
      p: 58,
      clean: 0,
      tax: 0.8,
      cap: 2,
      tags: ['pets', 'long'],
      min: 1,
      max: 30,
      mode: 'instant',
      policy: 'moderate',
      am: ['wifi', 'garden', 'parking'],
      rules: { pets: true, smoking: false, events: false, checkInFrom: '17:00', checkOutBefore: '11:00' },
      d: "Une chambre indépendante dans notre mas, avec sa salle d'eau et une entrée sur le jardin. Petit-déjeuner offert le premier matin.",
      de: 'An independent room in our farmhouse, with its shower room and a door onto the garden. Breakfast offered on the first morning.',
    },
    {
      id: 'ex-5',
      t: 'Studio sous les toits',
      te: 'Studio under the roof',
      c: 'Lyon, Croix-Rousse',
      city: 'Lyon',
      s: 'city',
      r: 4.7,
      n: 88,
      p: 72,
      clean: 20,
      tax: 1.1,
      cap: 2,
      tags: ['long'],
      min: 1,
      max: 30,
      mode: 'instant',
      policy: 'moderate',
      am: ['wifi', 'kitchen', 'workspace'],
      rules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      d: 'Un studio au dernier étage, sans ascenseur, avec vue sur les toits de la Croix-Rousse. Lit en mezzanine, coin bureau.',
      de: 'A top-floor studio, no lift, with a view over the roofs of the Croix-Rousse. Mezzanine bed, desk corner.',
    },
    {
      id: 'ex-6',
      t: 'Cabane dans les pins',
      te: 'Cabin in the pines',
      c: 'Lacanau, Gironde',
      city: 'Lacanau',
      s: 'sea',
      r: 4.8,
      n: 23,
      p: 85,
      clean: 30,
      tax: 1.2,
      cap: 4,
      tags: ['pets'],
      min: 2,
      max: 14,
      mode: 'instant',
      policy: 'flexible',
      am: ['kitchen', 'parking', 'garden'],
      rules: { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
      d: "Une cabane en bois à dix minutes à vélo de l'océan, terrasse sous les pins, douche extérieure. Pas de Wi-Fi, c'est voulu.",
      de: 'A wooden cabin ten minutes by bike from the ocean, terrace under the pines, outdoor shower. No Wi-Fi, on purpose.',
    },
    {
      id: 'ex-7',
      t: 'Ferme rénovée, 8 couchages',
      te: 'Renovated farmhouse, sleeps 8',
      c: "Beaune, Côte-d'Or",
      city: 'Beaune',
      s: 'field',
      r: 4.9,
      n: 19,
      p: 210,
      clean: 70,
      tax: 1.5,
      cap: 8,
      tags: ['pets', 'long'],
      min: 2,
      max: 28,
      mode: 'request',
      policy: 'strict',
      am: ['wifi', 'kitchen', 'parking', 'garden', 'washer', 'dryer', 'tv'],
      rules: { pets: true, smoking: false, events: true, checkInFrom: '16:00', checkOutBefore: '10:00' },
      d: 'Une ferme bourguignonne rénovée, quatre chambres, une grande cuisine et une cour fermée. Les vignes commencent au bout du chemin.',
      de: 'A renovated Burgundy farmhouse, four bedrooms, a large kitchen and a closed courtyard. The vineyards start at the end of the lane.',
    },
    {
      id: 'ex-8',
      t: "Refuge d'altitude, 2 personnes",
      te: 'Mountain refuge for 2',
      c: 'Cauterets, Pyrénées',
      city: 'Cauterets',
      s: 'mount',
      r: 4.6,
      n: 9,
      p: 64,
      clean: 15,
      tax: 0.9,
      cap: 2,
      tags: [],
      min: 1,
      max: 7,
      mode: 'instant',
      policy: 'moderate',
      am: ['heating'],
      rules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '10:00' },
      d: "Un petit refuge de pierre à 1 400 m, accessible en voiture l'été. Chauffage au bois, eau de source, silence.",
      de: 'A small stone refuge at 1,400 m, reachable by car in summer. Wood heating, spring water, silence.',
    },
  ];
  const REVIEWS = {
    'ex-1': [
      {
        c: 'Vue superbe, hôtes adorables, tout était comme décrit.',
        ce: 'Superb view, lovely hosts, everything as described.',
        at: '2026-09-02',
        reply: { fr: 'Merci, revenez quand vous voulez !', en: 'Thank you, come back whenever you like!' },
      },
      {
        c: 'Parfait pour une semaine en famille. Le jardin est un plus.',
        ce: 'Perfect for a family week. The garden is a plus.',
        at: '2026-08-12',
        reply: null,
      },
    ],
    'ex-2': [
      {
        c: 'Très bien placé, calme malgré le centre.',
        ce: 'Very well placed, quiet despite the centre.',
        at: '2026-10-05',
        reply: null,
      },
    ],
    'ex-4': [
      {
        c: "Anne et Marc sont d'une gentillesse rare. Le petit-déjeuner, un régal.",
        ce: 'Anne and Marc are rarely kind. The breakfast, a treat.',
        at: '2026-06-20',
        reply: { fr: 'Quel plaisir de vous avoir reçus.', en: 'What a pleasure to have had you.' },
      },
    ],
  };
  const lang = () => ((document.documentElement.lang || 'fr').startsWith('en') ? 'en' : 'fr');
  const full = x => ({
    id: x.id,
    hostId: 'host-' + x.id,
    title: lang() === 'en' ? x.te : x.t,
    description: lang() === 'en' ? x.de : x.d,
    language: lang(),
    defaultLanguage: 'fr',
    city: x.city,
    country: 'FR',
    capacity: x.cap,
    nightlyPrice: x.p * 100,
    cleaningFee: x.clean * 100,
    currency: 'EUR',
    cancellationPolicy: x.policy,
    status: 'published',
    suspendedBy: null,
    minNights: x.min,
    maxNights: x.max,
    touristTax: Math.round(x.tax * 100),
    bookingMode: x.mode,
    amenities: x.am,
    houseRules: x.rules,
    organisationId: null,
    verified: x.r >= 4.8,
    verifiedAt: x.r >= 4.8 ? '2026-06-01T00:00:00.000Z' : null,
    registrationNumber: null,
    rating: { cleanliness: x.r, accuracy: x.r, communication: x.r, overall: x.r, count: x.n },
    trader: null,
    cityTouristTax: { childrenUnder: 18 },
  });
  const nightsOf = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const price = (x, q) => {
    const n = nightsOf(q.get('checkIn'), q.get('checkOut'));
    const guests = Number(q.get('guests') || 1);
    const children = Number(q.get('children') || 0);
    if (!(n > 0)) return { status: 400, data: { error: 'NoNight' } };
    if (guests > x.cap) return { status: 400, data: { error: 'TooManyGuests' } };
    if (children > guests) return { status: 400, data: { error: 'MoreChildrenThanGuests' } };
    if (n < x.min) return { status: 400, data: { error: 'StayShorterThanListingTakes' } };
    if (n > x.max) return { status: 400, data: { error: 'StayLongerThanListingTakes' } };
    const fr = lang() === 'fr';
    const lines = [
      {
        label: fr ? `${n} nuit${n > 1 ? 's' : ''} × ${x.p},00 €` : `${n} night${n > 1 ? 's' : ''} × €${x.p}.00`,
        for: 'host',
        amount: n * x.p * 100,
      },
      ...(x.clean ? [{ label: fr ? 'Frais de ménage' : 'Cleaning fee', for: 'host', amount: x.clean * 100 }] : []),
      {
        label: fr ? 'Taxe de séjour' : 'Tourist tax',
        for: 'external',
        amount: Math.round(n * (guests - children) * x.tax * 100),
      },
      { label: fr ? 'Frais de service OpenStay' : 'OpenStay service fee', for: 'platform', amount: 0 },
    ];
    return {
      status: 200,
      data: {
        listingId: x.id,
        checkIn: q.get('checkIn'),
        checkOut: q.get('checkOut'),
        guests,
        children,
        nights: n,
        lines,
        nightlyPrices: [],
        total: lines.reduce((s, l) => s + l.amount, 0),
        currency: 'EUR',
        cancellationPolicy: x.policy,
        houseRules: x.rules,
        code: null,
        at: new Date().toISOString(),
      },
    };
  };
  // What the pages read, answered from the examples; everything else is pre-launch.
  function answer(path, method) {
    const url = new URL(path, 'https://example.invalid');
    const q = url.searchParams;
    const p = url.pathname;
    let m;
    if (method !== 'GET') return { status: 503, data: { error: 'PreLaunch' } };
    if (p === '/listings') {
      const city = (q.get('city') || '').toLowerCase();
      if (!city) return { status: 400, data: { error: 'SearchNeedsCityOrArea' } };
      const guests = Number(q.get('guests') || 1);
      const max = q.get('maxPrice') ? Number(q.get('maxPrice')) : Infinity;
      const pets = q.get('pets') === 'true';
      return {
        status: 200,
        data: L.filter(
          x =>
            (x.city.toLowerCase() === city || x.c.toLowerCase().includes(city)) &&
            x.cap >= guests &&
            x.p * 100 <= max &&
            (!pets || x.tags.includes('pets')),
        ).map(full),
      };
    }
    if ((m = p.match(/^\/listings\/([^/]+)$/))) {
      const x = L.find(y => y.id === m[1]);
      return x ? { status: 200, data: full(x) } : { status: 404, data: { message: 'no' } };
    }
    if ((m = p.match(/^\/listings\/([^/]+)\/price$/))) {
      const x = L.find(y => y.id === m[1]);
      return x ? price(x, q) : { status: 404, data: { message: 'no' } };
    }
    if ((m = p.match(/^\/listings\/([^/]+)\/calendar$/))) {
      const out = [];
      const d = new Date(q.get('from'));
      const to = new Date(q.get('to'));
      while (d < to) {
        out.push({ date: d.toISOString().slice(0, 10), available: true, source: null });
        d.setDate(d.getDate() + 1);
      }
      return { status: 200, data: out };
    }
    if ((m = p.match(/^\/listings\/([^/]+)\/reviews$/)))
      return {
        status: 200,
        data: (REVIEWS[m[1]] || []).map((r, i) => ({
          id: m[1] + '-r' + i,
          bookingId: 'b',
          authorId: 'a',
          cleanliness: 5,
          accuracy: 5,
          communication: 5,
          comment: lang() === 'en' ? r.ce : r.c,
          createdAt: r.at + 'T10:00:00.000Z',
          reply: r.reply ? { text: r.reply[lang()], createdAt: r.at + 'T12:00:00.000Z' } : null,
        })),
      };
    if ((m = p.match(/^\/hosts\/([^/]+)\/rating$/))) {
      const x = L.find(y => 'host-' + y.id === m[1]);
      return x ? { status: 200, data: { overall: x.r, count: x.n } } : { status: 404, data: { message: 'no' } };
    }
    return { status: 404, data: { message: 'no' } };
  }
  // The home page's list, in its own words.
  const list = () => L.map(x => ({ ...x, t: lang() === 'en' ? x.te : x.t }));
  return { list, answer };
})();
