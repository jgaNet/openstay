// The towns of the world, as a search names them: suggestions while the person types a destination, and a town's point when a
// search looks around it. Both are asked of Photon (komoot), a search of OpenStreetMap's data made to answer as one types; the
// person's browser sends it what is typed. Only places that are towns are kept (a city, a town, a village), each with its region
// and its country to tell two of the same name apart. A failure is no answer: the search goes on with what was typed.
window.AkostePlaces = (() => {
  const PHOTON = 'https://photon.komoot.io/api/';
  const TOWNS = ['city', 'town', 'village'];
  const LANGS = ['fr', 'en', 'de', 'it'];

  async function ask(text, lang, limit) {
    const p = new URLSearchParams({ q: text, limit: String(limit * 2) });
    if (LANGS.includes(lang)) p.set('lang', lang);
    for (const value of TOWNS) p.append('osm_tag', `place:${value}`);
    try {
      const r = await fetch(`${PHOTON}?${p}`, { headers: { accept: 'application/json' } });
      if (!r.ok) return [];
      const body = await r.json();
      const seen = new Set();
      return (Array.isArray(body && body.features) ? body.features : [])
        .map(feature => {
          const props = feature.properties || {};
          const [longitude, latitude] = (feature.geometry && feature.geometry.coordinates) || [];
          if (typeof props.name !== 'string' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
          if (props.osm_key && props.osm_key !== 'place') return null;
          const region = [props.state, props.country].filter(each => typeof each === 'string' && each);
          return { name: props.name, label: [props.name, ...region].join(', '), latitude, longitude };
        })
        .filter(each => each && !seen.has(each.label) && seen.add(each.label))
        .slice(0, limit);
    } catch {
      return [];
    }
  }

  return {
    /** Up to `limit` towns whose name starts like `text`, the best match first. */
    suggest: (text, lang, limit = 6) => ask(text, lang, limit),
    /** The point of the town named `text`, the best match, or null. */
    point: async (text, lang) => {
      const [best] = await ask(text, lang, 1);
      return best ? { latitude: best.latitude, longitude: best.longitude } : null;
    },
  };
})();
