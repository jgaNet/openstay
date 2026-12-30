import { useState } from 'preact/hooks';

import { kindOf } from '@web/lib/trip';
import { STAGE_COLOURS, type MapPin, type Tiles } from '@web/lib/tripView';

/**
 * A map drawn from the tiles an answer gives (ADR 187): the tiles' address with its `{z}`, `{x}`, `{y}`, as images, and the points
 * over them — a stage its house, a visit its number in the day's order, a stage of the whole trip its number in its colour —
 * joined in that order. No library and no script loaded: the site's maps (map.js, Leaflet) write markup from strings and load
 * from an address, which a view of the assistant never does; the frame's policy decides whether the tiles load.
 */
const MAP_W = 640;
const MAP_H = 300;
const TILE = 256;

const project = (lat: number, lng: number, zoom: number) => {
  const scale = TILE * 2 ** zoom;
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
};
const pc = (value: number, whole: number) => `${((value / whole) * 100).toFixed(3)}%`;

/** A tile: one that does not load leaves the map's ground, never a broken picture. */
function Tile({ src, left, top }: { src: string; left: number; top: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      class="tile"
      draggable={false}
      onError={() => setFailed(true)}
      style={{ left: pc(left, MAP_W), top: pc(top, MAP_H), width: pc(TILE, MAP_W), height: pc(TILE, MAP_H) }}
    />
  );
}

export function TileMap({
  points,
  tiles,
  label,
  zoom: closest = 17,
}: {
  points: MapPin[];
  tiles: Tiles;
  label: string;
  /** The closest the map comes, when its points fit: 17 by default, a street; 19 a building. */
  zoom?: number;
}) {
  const fits = (zoom: number) => {
    const placed = points.map(point => project(point.lat, point.lng, zoom));
    const xs = placed.map(point => point.x);
    const ys = placed.map(point => point.y);
    return Math.max(...xs) - Math.min(...xs) <= MAP_W - 80 && Math.max(...ys) - Math.min(...ys) <= MAP_H - 70;
  };
  let zoom = closest;
  while (zoom > 2 && !fits(zoom)) zoom -= 1;
  const placed = points.map(point => ({ ...point, ...project(point.lat, point.lng, zoom) }));
  const xs = placed.map(point => point.x);
  const ys = placed.map(point => point.y);
  const left = (Math.min(...xs) + Math.max(...xs)) / 2 - MAP_W / 2;
  const top = (Math.min(...ys) + Math.max(...ys)) / 2 - MAP_H / 2;
  const count = 2 ** zoom;
  const images: { src: string; left: number; top: number }[] = [];
  for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + MAP_H) / TILE); ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + MAP_W) / TILE); tx++) {
      const src = tiles.url
        .replace('{z}', String(zoom))
        .replace('{x}', String(((tx % count) + count) % count))
        .replace('{y}', String(ty));
      images.push({ src, left: tx * TILE - left, top: ty * TILE - top });
    }
  }
  // The day's order: where it starts, its visits by their number, where it ends.
  const stages = placed.filter(point => point.kind === 'stage');
  const order = [stages[0], ...placed.filter(point => point.kind !== 'stage'), stages[stages.length - 1]].filter(
    Boolean,
  );
  return (
    <div class="day-map" role="img" aria-label={label}>
      {images.map(image => (
        <Tile key={image.src} {...image} />
      ))}
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="none" aria-hidden="true" class="path">
        {order.length > 1 ? (
          <polyline
            points={order.map(point => `${(point.x - left).toFixed(1)},${(point.y - top).toFixed(1)}`).join(' ')}
          />
        ) : null}
      </svg>
      {placed.map(point => (
        <span
          class={
            point.kind === 'stage'
              ? 'pin stage'
              : point.kind === 'leg'
                ? `pin stop s${(Number(point.n) - 1) % STAGE_COLOURS}`
                : `pin k-${kindOf(point)}`
          }
          aria-hidden="true"
          style={{ left: pc(point.x - left, MAP_W), top: pc(point.y - top, MAP_H) }}
        >
          {point.kind === 'stage' ? '⌂' : String(point.n)}
        </span>
      ))}
      <small class="credit">{tiles.attribution}</small>
    </div>
  );
}
