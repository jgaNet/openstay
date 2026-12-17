// The maps of the site, on Leaflet and OpenStreetMap's tiles, loaded only when a page shows one. Three uses: a place
// (a hotel's exact point, or a home's to within the hundred metres the API answers it, ADR 115), the results of a
// search (each with its link, and "search this area"), and a picker for a host (a click, a dragged marker, or an
// address found with OpenStreetMap's Nominatim). Its texts follow the page's language.
window.AkosteMap = (() => {
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  let loading = null;
  function load() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = LEAFLET + 'leaflet.min.css';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = LEAFLET + 'leaflet.min.js';
      js.onload = () => resolve(window.L);
      js.onerror = () => reject(new Error('Leaflet did not load'));
      document.head.appendChild(js);
    });
    return loading;
  }
  const TEXTS = {
    fr: {
      approximate: "Position à {m} m près : l'hôte vous donne l'adresse exacte une fois le séjour réservé.",
      searchHere: 'Chercher dans cette zone',
      find: 'Trouver',
      address: 'Une adresse',
      notFound: 'Adresse introuvable.',
      pick: 'Cliquez sur la carte, ou déplacez le repère, pour placer le point.',
      unavailable: "La carte n'a pas pu être chargée.",
      from: 'dès {price}',
    },
    en: {
      approximate: 'Placed to within {m} m: the host gives you the exact address once the stay is booked.',
      searchHere: 'Search this area',
      find: 'Find',
      address: 'An address',
      notFound: 'Address not found.',
      pick: 'Click the map, or drag the marker, to place the point.',
      unavailable: 'The map could not be loaded.',
      from: 'from {price}',
    },
  };
  const T = () => TEXTS[(document.documentElement.lang || 'fr').startsWith('en') ? 'en' : 'fr'];
  function base(L, el, center, zoom) {
    const map = L.map(el, { scrollWheelZoom: false }).setView(center, zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    return map;
  }
  const fail = el => {
    el.innerHTML = `<p class="muted small map-fail">${T().unavailable}</p>`;
  };
  // A place as the API answers it (ADR 115): a home's point is already moved by up to `withinMetres` from the host's,
  // so the page draws a circle of that radius around it; a hotel's, `withinMetres` 0, is its exact point.
  async function place(el, { latitude, longitude, withinMetres, label }) {
    try {
      const L = await load();
      if (!withinMetres) {
        const map = base(L, el, [latitude, longitude], 16);
        const marker = L.marker([latitude, longitude]).addTo(map);
        if (label) marker.bindPopup(label);
      } else {
        const map = base(L, el, [latitude, longitude], 16);
        L.circle([latitude, longitude], {
          radius: withinMetres,
          color: '#1b4a61',
          fillColor: '#1b4a61',
          fillOpacity: 0.15,
          weight: 1,
        }).addTo(map);
        el.insertAdjacentHTML('afterend', `<p class="muted small">${T().approximate.replace('{m}', withinMetres)}</p>`);
      }
    } catch {
      fail(el);
    }
  }
  // Results: items { id, latitude, longitude, label, href, price, amount }, at the points the API answers; onArea({ south, west, north, east }).
  async function results(el, items, onArea) {
    try {
      const L = await load();
      if (el._map) el._map.remove();
      const placed = items.filter(i => Number.isFinite(i.latitude) && Number.isFinite(i.longitude));
      const map = base(
        L,
        el,
        placed.length ? [placed[0].latitude, placed[0].longitude] : [46.6, 2.4],
        placed.length ? 12 : 5,
      );
      el._map = map;
      // Items at the same point (the room types of one hotel) are one pin, at the lowest price, listing each.
      const groups = new Map();
      for (const i of placed) {
        const at = [i.latitude, i.longitude];
        const key = at.map(n => n.toFixed(5)).join(',');
        if (!groups.has(key)) groups.set(key, { at, items: [] });
        groups.get(key).items.push(i);
      }
      const points = [...groups.values()].map(({ at, items: here }) => {
        here.sort((a, b) => (a.amount || 0) - (b.amount || 0));
        const label = here.length > 1 ? T().from.replace('{price}', here[0].price) : here[0].price;
        const icon = L.divIcon({ className: 'price-pin', html: `<span>${label}</span>`, iconSize: null });
        L.marker(at, { icon })
          .addTo(map)
          .bindPopup(here.map(i => `<a href="${i.href}">${i.label}</a> · ${i.price}`).join('<br>'));
        return at;
      });
      if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 14 });
      if (onArea) {
        const Control = L.Control.extend({
          onAdd() {
            const b = L.DomUtil.create('button', 'pill-btn map-search');
            b.type = 'button';
            b.textContent = T().searchHere;
            L.DomEvent.disableClickPropagation(b);
            b.addEventListener('click', () => {
              const z = map.getBounds();
              const r = n => n.toFixed(5);
              onArea({ south: r(z.getSouth()), west: r(z.getWest()), north: r(z.getNorth()), east: r(z.getEast()) });
            });
            return b;
          },
        });
        new Control({ position: 'topright' }).addTo(map);
      }
      setTimeout(() => map.invalidateSize(), 50);
    } catch {
      fail(el);
    }
  }
  // A place typed by a person, found with OpenStreetMap's Nominatim, in the page's language: its point and what the address
  // says of it — { latitude, longitude, label, address, city, country (ISO code, in capitals) } — or null when nothing is found
  // or Nominatim cannot be reached. The search of experiences turns a place into a point with it, and the pickers too.
  async function locate(text) {
    const q = String(text || '').trim();
    if (!q) return null;
    try {
      const lang = (document.documentElement.lang || 'fr').slice(0, 2);
      const r = await fetch(
        'https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&accept-language=' +
          lang +
          '&q=' +
          encodeURIComponent(q),
        { headers: { accept: 'application/json' } },
      );
      const found = await r.json();
      if (!Array.isArray(found) || !found.length) return null;
      const a = found[0].address || {};
      const street = [a.house_number, a.road || a.pedestrian || a.footway || a.path].filter(Boolean).join(' ');
      const latitude = Number(found[0].lat);
      const longitude = Number(found[0].lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      return {
        latitude,
        longitude,
        label: found[0].display_name || q,
        address: street || found[0].name || '',
        city: a.city || a.town || a.village || a.municipality || a.county || '',
        country: (a.country_code || '').toUpperCase(),
      };
    } catch {
      return null;
    }
  }
  // A host's picker: starts at the point it has, or at its city found by its name; onPick({ latitude, longitude }).
  async function picker(el, { latitude, longitude, query }, onPick) {
    try {
      const L = await load();
      el.innerHTML = `<div class="inline map-find"><input type="text" placeholder="${T().address}" value="${(query || '').replace(/"/g, '&quot;')}" /><button type="button" class="pill-btn">${T().find}</button></div><div class="map-box"></div><p class="muted small">${T().pick}</p>`;
      const box = el.querySelector('.map-box');
      const has = Number.isFinite(latitude) && Number.isFinite(longitude);
      const map = base(L, box, has ? [latitude, longitude] : [46.6, 2.4], has ? 16 : 5);
      let marker = null;
      // A point found from an address carries what the address said of the place (its street, its town, its country), for a
      // form that asks them too; a click or a drag carries the point alone.
      const set = (lat, lng, move, found = null) => {
        const at = [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
        if (marker) marker.setLatLng(at);
        else {
          marker = L.marker(at, { draggable: true }).addTo(map);
          marker.on('dragend', () => {
            const p = marker.getLatLng();
            set(p.lat, p.lng, false);
          });
        }
        if (move) map.setView(at, Math.max(map.getZoom(), 16));
        onPick({ latitude: at[0], longitude: at[1] }, found);
      };
      if (has) set(latitude, longitude, false);
      map.on('click', e => set(e.latlng.lat, e.latlng.lng, false));
      const input = el.querySelector('input');
      const find = async () => {
        const found = await locate(input.value);
        if (!found) return void (el.querySelector('p').textContent = T().notFound);
        set(found.latitude, found.longitude, true, found);
      };
      el.querySelector('button').addEventListener('click', find);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          find();
        }
      });
      setTimeout(() => map.invalidateSize(), 50);
    } catch {
      fail(el);
    }
  }
  return { place, results, picker, locate };
})();
