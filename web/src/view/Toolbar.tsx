import type { ComponentChildren } from 'preact';

import { useKit } from './bridge';

/** The bar under a view: refresh, full screen where the host offers it, and the line a screen reader reads. */
export function Toolbar({ children }: { children?: ComponentChildren }) {
  const kit = useKit();
  const { t } = kit;
  return (
    <footer class="toolbar">
      <button type="button" id="refresh" disabled={kit.reading} onClick={() => void kit.refresh()}>
        {kit.reading ? t.refreshing : t.refresh}
      </button>
      {kit.displayModes.includes('fullscreen') ? (
        <button type="button" id="fullscreen" onClick={() => void kit.fullscreen()}>
          {kit.displayMode === 'fullscreen' ? t.exitFullscreen : t.fullscreen}
        </button>
      ) : null}
      {children}
      <span id="status" class="sr-only" role="status" />
    </footer>
  );
}
