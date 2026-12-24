/** A line icon of the site, drawn from its path (24 × 24), hidden from a screen reader: what it says is said beside it. */
export function IconSvg({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
