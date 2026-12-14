// The home page's showcase when an API is configured: the example listings Akoste holds (the listings of a demo
// host, `example: true`), read from the API instead of examples.js, with filters made from what they are — their
// settings (by the sea, in the mountains, in the countryside, in a city), their countries, pets, instant booking, long stays,
// room for a family. They are found with `example=only` over the whole map,
// so a real listing is never mixed in, and every card is badged: an example is shown, never booked.
// Without an API the page keeps examples.js. Each card says what three nights for two cost, all included.
window.OpenStayHomeExamples = async function ({ T, locale, cards, cats, eur, eur0 }) {
  const S = window.OpenStay;
  if (!S || !S.api || S.demo) return false;
  const lang = (document.documentElement.lang || 'fr').startsWith('en') ? 'en' : 'fr';
  const get = async path => {
    try {
      const r = await fetch(S.api + path, { headers: { accept: 'application/json', 'accept-language': lang } });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const nights = 3,
    guests = 2;
  const start = new Date(Date.now() + 21 * 86400000);
  const checkIn = start.toISOString().slice(0, 10);
  const checkOut = new Date(start.getTime() + nights * 86400000).toISOString().slice(0, 10);

  const found = await get('/listings?south=-85&north=85&west=-180&east=180&example=only');
  if (!Array.isArray(found) || !found.length) return false;
  // What the filters read (house rules, booking mode, longest stay) is on the listing itself; the price of the stay too.
  const listings = await Promise.all(
    found.map(async l => {
      const [detail, price] = await Promise.all([
        get(`/listings/${encodeURIComponent(l.id)}`),
        get(`/listings/${encodeURIComponent(l.id)}/price?checkIn=${checkIn}&checkOut=${checkOut}&guests=${guests}`),
      ]);
      return { ...l, detail: detail || {}, price };
    }),
  );
  listings.sort((a, b) => a.city.localeCompare(b.city, locale) || a.nightlyPrice - b.nightlyPrice);

  const cityName = c => (T.cities && T.cities[c]) || c;
  const regions = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([locale], { type: 'region' }) : null;
  const countryName = c => (regions && regions.of(c)) || c;
  const countries = [...new Set(listings.map(l => l.country).filter(Boolean))].sort((a, b) =>
    countryName(a).localeCompare(countryName(b), locale),
  );
  // The settings a traveller looks for first (ADR 122), each a filter when an example has it, named as Akoste names it.
  const families = (await get('/listing-settings')) || [];
  const labelOf = name => families.flatMap(f => f.settings).find(x => x.name === name)?.label || name;
  const MAIN_SETTINGS = ['seaside', 'mountains', 'countryside', 'city'];
  const filters = [
    { key: 'all', label: T.all, test: () => true },
    ...MAIN_SETTINGS.map(name => ({
      key: 'setting:' + name,
      label: labelOf(name),
      test: l => (l.detail.settings || []).includes(name),
    })),
    ...(countries.length > 1
      ? countries.map(c => ({ key: 'country:' + c, label: countryName(c), test: l => l.country === c }))
      : []),
    { key: 'instant', label: T.instant, test: l => l.detail.bookingMode === 'instant' },
    { key: 'pets', label: T.pets, test: l => !!(l.detail.houseRules && l.detail.houseRules.pets) },
    { key: 'long', label: T.long, test: l => (l.detail.maxNights || 0) >= 28 },
    { key: 'family', label: T.family, test: l => l.capacity >= 4 },
  ].filter(f => f.key === 'all' || listings.some(f.test));

  function card(l) {
    const a = document.createElement('a');
    a.className = 'card';
    a.href = `${T.listingPath}${S.keep ? S.keep + '&' : '?'}checkIn=${checkIn}&checkOut=${checkOut}&guests=${guests}#${encodeURIComponent(l.id)}`;
    const photo = l.photos && l.photos[0];
    const cover = photo
      ? `<img src="${S.esc(photo.url)}" alt="" loading="lazy" class="cover-photo" />`
      : `<svg aria-hidden="true"><use href="#sc-city"/></svg>`;
    const total =
      l.price && l.price.total
        ? `<span class="total">${eur(l.price.total / 100)} ${T.forW} ${nights} ${T.nights}, ${T.allIn}</span>`
        : '';
    a.innerHTML = `<div class="cover">${cover}<span class="badge">${T.example}</span><span class="heart" aria-hidden="true"><svg><use href="#ic-heart"/></svg></span></div>
      <div class="row"><h3>${S.esc(l.title)}</h3></div>
      <div class="sub">${S.esc(cityName(l.city))}</div>
      <div class="price tabular"><b>${eur0(l.nightlyPrice / 100)}</b> <span class="muted">${T.aNight}</span>${total}</div>`;
    return a;
  }
  function show(key) {
    const f = filters.find(x => x.key === key) || filters[0];
    group
      .querySelectorAll('.cat')
      .forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === f.key ? 'true' : 'false'));
    cards.innerHTML = '';
    listings.filter(f.test).forEach(l => cards.appendChild(card(l)));
    const answer = document.getElementById('answer');
    if (answer) answer.classList.remove('on');
    const map = document.getElementById('results-map');
    if (map) map.hidden = true;
  }
  // The filters replace the static categories; a clone of the group drops their listeners.
  const group = cats.cloneNode(false);
  group.hidden = false;
  filters.forEach(f => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat';
    b.dataset.cat = f.key;
    b.textContent = f.label;
    b.addEventListener('click', () => show(f.key));
    group.appendChild(b);
  });
  cats.replaceWith(group);
  show('all');
  return true;
};

// The row of filters scrolls sideways: its edges fade where more filters wait, and on a computer a round arrow on each
// such edge scrolls it by most of its width. The row itself is replaced once the examples arrive, so the rail asks for
// it at each event. The arrows are for the mouse: the keyboard reaches every filter, which scrolls into view.
document.querySelectorAll('.cats-rail').forEach(rail => {
  const row = () => rail.querySelector('.cats');
  const update = () => {
    const r = row();
    const room = r && !r.hidden ? r.scrollWidth - r.clientWidth : 0;
    rail.classList.toggle('can-left', room > 1 && r.scrollLeft > 1);
    rail.classList.toggle('can-right', room > 1 && r.scrollLeft < room - 1);
  };
  const step = dir => {
    const r = row();
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    r.scrollBy({ left: dir * r.clientWidth * 0.7, behavior: smooth ? 'smooth' : 'auto' });
  };
  rail.querySelector('.cats-step.prev').addEventListener('click', () => step(-1));
  rail.querySelector('.cats-step.next').addEventListener('click', () => step(1));
  rail.addEventListener('scroll', update, true);
  new MutationObserver(update).observe(rail, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
  new ResizeObserver(update).observe(rail);
  update();
});
