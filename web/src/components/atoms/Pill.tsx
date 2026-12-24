import type { ComponentChildren } from 'preact';

/** A short status word in a pill (the site's `.pill`), its kind as its class. */
export function Pill({ kind, children }: { kind?: string; children: ComponentChildren }) {
  return <span class={['pill', kind].filter(Boolean).join(' ')}>{children}</span>;
}
