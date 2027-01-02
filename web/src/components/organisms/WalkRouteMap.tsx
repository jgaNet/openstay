import { useEffect, useRef, useState } from 'preact/hooks';

import type { Point, WalkRoute } from '@web/lib/walk';

/**
 * The map of the way to the next place, in the walk (ADR 247): OpenFreeMap's « Bright » style drawn by MapLibre, loaded only when a
 * way is shown; the way, the place at its end, and the walker, followed as they go unless they moved the map themselves.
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

const lineOf = (route: WalkRoute) => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: route.line.map(p => [p.lng, p.lat]) },
});

export function WalkRouteMap({
  route,
  at,
  to,
  label,
  failed,
}: {
  route: WalkRoute;
  at: Point;
  to: Point;
  label: string;
  failed: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const walker = useRef<any>(null);
  const end = useRef<any>(null);
  const follow = useRef(true);
  const [broken, setBroken] = useState(false);

  // The map, once: the style, the way's line, the two markers.
  useEffect(() => {
    let gone = false;
    load()
      .then(maplibre => {
        if (gone || !box.current) return;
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
        end.current = new maplibre.Marker({ color: '#c2410c' }).setLngLat([to.lng, to.lat]).addTo(m);
        m.on('dragstart', () => (follow.current = false));
        m.on('load', () => {
          m.addSource('way', { type: 'geojson', data: lineOf(route) });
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
          // The credits folded to their button: open, they would cover the way on a phone.
          box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
          m.resize();
          fit(m, route, at);
        });
      })
      .catch(() => !gone && setBroken(true));
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // A new way (the walker left the old one): drawn, and the map shows all of it again.
  useEffect(() => {
    const m = map.current;
    const source = m?.getSource?.('way');
    if (!source) return;
    source.setData(lineOf(route));
    end.current?.setLngLat([to.lng, to.lat]);
    follow.current = true;
    fit(m, route, at);
  }, [route]);

  // The walker, where they are; the map with them while they leave it be.
  useEffect(() => {
    walker.current?.setLngLat([at.lng, at.lat]);
    if (follow.current && map.current?.getSource?.('way'))
      map.current.easeTo({ center: [at.lng, at.lat], duration: 600 });
  }, [at.lat, at.lng]);

  if (broken) return <p class="muted small map-fail">{failed}</p>;
  return <div class="walk-route-map" ref={box} role="img" aria-label={label} />;
}

function fit(m: any, route: WalkRoute, at: Point) {
  const lats = [...route.line.map(p => p.lat), at.lat];
  const lngs = [...route.line.map(p => p.lng), at.lng];
  m.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: 36, duration: 0, maxZoom: 17 },
  );
}
