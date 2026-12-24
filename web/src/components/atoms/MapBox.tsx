import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

type Props = JSX.HTMLAttributes<HTMLDivElement> & {
  /** Draws the map in the box once it is on the page (map.js, `window.AkosteMap`); the box is map.js's from then on. */
  draw: (box: HTMLDivElement) => unknown;
};

/** A box a map of the site's (map.js) is drawn in, once, when the box is on the page; it holds nothing React draws. */
export function MapBox({ draw, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) void draw(box.current);
  }, []);
  return <div ref={box} {...rest} />;
}
