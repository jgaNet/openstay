import { useEffect, useRef, useState } from 'preact/hooks';

import type { Point, WalkRoute } from '@web/lib/walk';

/**
 * The walk's map (ADR 247), the artwork of its player: OpenFreeMap's « Bright » style drawn by MapLibre, loaded once the walk has a
 * position; the walker, followed as they go unless they moved the map themselves, the next place, and the way to it once asked.
 */

const MAPLIBRE = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/';
const STYLE = 'https://tiles.openfreemap.org/styles/bright';

type MapLibre = any;
let loading: Promise<MapLibre> | null = null;
function load(): Promise<MapLibre> {
  const w = window as any;
  if (w.maplibregl) return Promise.resolve(w.maplibregl);
  loading ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `${MAPLIBRE}maplibre-gl.min.css`;
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = `${MAPLIBRE}maplibre-gl.min.js`;
    js.onload = () => resolve(w.maplibregl);
    js.onerror = () => {
      loading = null;
      reject(new Error('MapLibre did not load'));
    };
    document.head.appendChild(js);
  });
  return loading;
}

const lineOf = (route: WalkRoute | null) =>
  route
    ? {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: route.line.map(p => [p.lng, p.lat]) },
      }
    : { type: 'FeatureCollection', features: [] };

export function WalkRouteMap({
  route,
  at,
  to,
  places,
  onPick,
  label,
  failed,
}: {
  route: WalkRoute | null;
  at: Point;
  to: Point | null;
  /** The places around, each a button on the map: touched, the way to it is asked. */
  places: { id: string; title: string; point: Point; heard: boolean }[];
  onPick: (id: string) => void;
  label: string;
  failed: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const lib = useRef<any>(null);
  const walker = useRef<any>(null);
  const end = useRef<any>(null);
  const follow = useRef(true);
  const ready = useRef(false);
  const [broken, setBroken] = useState(false);
  const around = useRef<any[]>([]);
  const now = useRef({ route, at, to, places, onPick });
  now.current = { route, at, to, places, onPick };
  // The places around, as buttons named for them; a place heard already is drawn dim.
  const mark = () => {
    const m = map.current;
    if (!m || !lib.current) return;
    around.current.forEach(x => x.remove());
    around.current = now.current.places.map(p => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `walk-route-place${p.heard ? ' heard' : ''}`;
      dot.dataset.place = p.id;
      dot.setAttribute('aria-label', p.title);
      dot.title = p.title;
      dot.addEventListener('click', e => {
        e.stopPropagation();
        now.current.onPick(p.id);
      });
      return new lib.current.Marker({ element: dot }).setLngLat([p.point.lng, p.point.lat]).addTo(m);
    });
  };

  const place = () => {
    const m = map.current;
    const target = now.current.to;
    if (!m || !lib.current) return;
    if (!target) {
      end.current?.remove();
      end.current = null;
    } else if (end.current) end.current.setLngLat([target.lng, target.lat]);
    else end.current = new lib.current.Marker({ color: '#c2410c' }).setLngLat([target.lng, target.lat]).addTo(m);
  };
  const show = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    m.getSource('way')?.setData(lineOf(now.current.route));
    // With a way, the map shows it and follows the walker; without, it shows the places around and stays where it is.
    follow.current = !!now.current.route;
    const points = now.current.route ? now.current.route.line : now.current.places.map(p => p.point);
    if (points.length) fit(m, points, now.current.at);
    else m.easeTo({ center: [now.current.at.lng, now.current.at.lat], zoom: 16, duration: 0 });
  };

  // The map, once: the style, the way's line (empty until one is asked), the walker and the next place.
  useEffect(() => {
    let gone = false;
    let sized: ResizeObserver | null = null;
    load()
      .then(maplibre => {
        if (gone || !box.current) return;
        lib.current = maplibre;
        const m = new maplibre.Map({
          container: box.current,
          style: STYLE,
          center: [at.lng, at.lat],
          zoom: 16,
          attributionControl: { compact: true },
        });
        map.current = m;
        const dot = document.createElement('span');
        dot.className = 'walk-route-me';
        walker.current = new maplibre.Marker({ element: dot }).setLngLat([at.lng, at.lat]).addTo(m);
        place();
        mark();
        m.on('dragstart', () => (follow.current = false));
        m.on('load', () => {
          m.addSource('way', { type: 'geojson', data: lineOf(null) });
          m.addLayer({
            id: 'way-casing',
            type: 'line',
            source: 'way',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#ffffff', 'line-width': 9 },
          });
          m.addLayer({
            id: 'way',
            type: 'line',
            source: 'way',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#1f5f7a', 'line-width': 5 },
          });
          // The credits folded to their button: open, they would cover the artwork on a phone.
          box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
          m.resize();
          ready.current = true;
          show();
        });
        // The artwork enlarged to the whole screen, or back: the map follows its box, and shows the way again.
        let size = box.current.clientWidth;
        sized = new ResizeObserver(() => {
          if (!box.current || box.current.clientWidth === size) return;
          size = box.current.clientWidth;
          m.resize();
          show();
        });
        sized.observe(box.current);
      })
      .catch(() => !gone && setBroken(true));
    return () => {
      gone = true;
      sized?.disconnect();
      map.current?.remove();
      map.current = null;
      ready.current = false;
    };
  }, []);

  // A way asked, asked again or put away: drawn, and the map shows all of it, or the walker again.
  useEffect(show, [route]);
  // The place the way leads to: its marker moved, or gone.
  useEffect(place, [to?.lat, to?.lng]);
  useEffect(mark, [places.map(p => `${p.id}:${p.heard}`).join(',')]);
  // The walker, where they are; the map with them while they leave it be.
  useEffect(() => {
    walker.current?.setLngLat([at.lng, at.lat]);
    if (follow.current && ready.current) map.current.easeTo({ center: [at.lng, at.lat], duration: 600 });
  }, [at.lat, at.lng]);

  if (broken) return <p class="muted small map-fail">{failed}</p>;
  return <div class="walk-route-map" ref={box} role="group" aria-label={label} />;
}

function fit(m: any, line: Point[], at: Point) {
  const lats = [...line.map(p => p.lat), at.lat];
  const lngs = [...line.map(p => p.lng), at.lng];
  m.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: 36, duration: 0, maxZoom: 17 },
  );
}
