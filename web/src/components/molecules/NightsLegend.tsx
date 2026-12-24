/** What the colours of a calendar of nights say: each kind of night (`.swatch.<kind>`) and its words. */
export function NightsLegend({ label, kinds }: { label: string; kinds: [kind: string, text: string][] }) {
  return (
    <ul class="legend" aria-label={label}>
      {kinds.map(([kind, text]) => (
        <li key={kind}>
          <span class={`swatch ${kind}`} aria-hidden="true" />
          {text}
        </li>
      ))}
    </ul>
  );
}
