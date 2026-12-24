/** One figure of a dashboard: its name (`data-count`), what it counts, and how many ('—' when it is not known). */
export interface CountTile {
  name: string;
  count: string;
  label: string;
}

/** A dashboard's figures at a glance (`ul.tiles`): each one big, what it counts under it, in the order given. */
export function CountTiles({ label, tiles }: { label: string; tiles: CountTile[] }) {
  return (
    <ul class="tiles" aria-label={label}>
      {tiles.map(tile => (
        <li key={tile.name} data-count={tile.name}>
          <strong>{tile.count}</strong>
          <span>{tile.label}</span>
        </li>
      ))}
    </ul>
  );
}
