import { useRef, useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';
import type { Listing } from '@web/stores/host';

/**
 * The widget (the direct-channel storm): a frame the host puts on their own site, showing the nights and the price of a stay,
 * whose button opens the listing's page on Akoste in a new tab. Nothing to save: the code is the listing's.
 */
export function WidgetTool({ listing: l }: { listing: Listing }) {
  const T = words();
  const W = T.widget;
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLTextAreaElement>(null);
  const src = new URL(
    W.path + '?id=' + encodeURIComponent(l.id) + '&lang=' + (T.locale.startsWith('en') ? 'en' : 'fr'),
    location.href,
  ).href;
  const snippet = `<iframe src="${src}" width="360" height="300" style="border:0" title="Akoste"></iframe>`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
    } catch {
      code.current?.select();
    }
  };
  return (
    <details>
      <summary>{W.title}</summary>
      <p class="muted small">{W.explain}</p>
      <div class="field">
        <label for={`widget-${l.id}`}>{W.code}</label>
        <textarea ref={code} id={`widget-${l.id}`} rows={3} readOnly defaultValue={snippet} />
      </div>
      <button type="button" class="pill-btn" onClick={copy}>
        {copied ? W.copied : W.copy}
      </button>{' '}
      <a href={src} target="_blank" rel="noopener">
        {W.preview}
      </a>
    </details>
  );
}
