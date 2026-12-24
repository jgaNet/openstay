import { useEffect, useRef } from 'preact/hooks';

import type { Area } from '@web/lib/searchQuery';
import { useSearch } from '@web/stores/search';

/**
 * The map of the results (`#results-map`), drawn by the site's map helper (map.js → `window.AkosteMap.results`): a pin for each
 * result that has a point, and « search this area », which searches the rectangle it shows. Hidden while there is nothing to show.
 */
export function ResultsMap({ onArea }: { onArea(area: Area): void }) {
  const map = useSearch(state => state.map);
  const box = useRef<HTMLDivElement>(null);
  const area = useRef(onArea);
  area.current = onArea;
  useEffect(() => {
    const akosteMap = (window as any).AkosteMap;
    if (map && box.current && akosteMap) akosteMap.results(box.current, map.pins, (a: Area) => area.current(a));
  }, [map?.drawn]);
  return <div class="results-map" id="results-map" ref={box} hidden={!map} />;
}
