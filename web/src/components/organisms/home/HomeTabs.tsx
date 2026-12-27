import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export type HomeTab = 'sleep' | 'trip' | 'do';
export const HOME_TABS: HomeTab[] = ['sleep', 'trip', 'do'];

/**
 * The home page's three questions (ADR 236): where to sleep, a trip to prepare, what to do somewhere. The tabs follow the
 * ARIA tabs pattern (arrows, Home, End); every panel stays drawn and only the chosen one shows, so the request of the first keeps
 * its listeners. The hero carries the chosen tab (`data-tab`): its examples and its hosts' pill belong to the first.
 */
export function HomeTabs({
  label,
  names,
  panels,
}: {
  label: string;
  names: Record<HomeTab, string>;
  panels: Record<HomeTab, ComponentChildren>;
}) {
  const [tab, setTab] = useState<HomeTab>('sleep');
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.querySelector('.hero')?.setAttribute('data-tab', tab);
  }, [tab]);
  const pick = (next: HomeTab, focus = false) => {
    setTab(next);
    if (focus) tabs.current?.querySelector<HTMLElement>(`#tab-${next}`)?.focus();
  };
  const key = (e: KeyboardEvent) => {
    const at = HOME_TABS.indexOf(tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: HOME_TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(HOME_TABS[(to + HOME_TABS.length) % HOME_TABS.length], true);
  };
  return (
    <>
      <div class="ask-tabs" role="tablist" aria-label={label} ref={tabs} onKeyDown={key}>
        {HOME_TABS.map(id => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-controls={`panel-${id}`}
            aria-selected={id === tab ? 'true' : 'false'}
            tabIndex={id === tab ? 0 : -1}
            onClick={() => pick(id)}
          >
            {names[id]}
          </button>
        ))}
      </div>
      {HOME_TABS.map(id => (
        <div
          key={id}
          class="ask-panel"
          role="tabpanel"
          id={`panel-${id}`}
          aria-labelledby={`tab-${id}`}
          hidden={id !== tab}
        >
          {panels[id]}
        </div>
      ))}
    </>
  );
}

/** Where a request of the tabs goes: a page of the app (`base`, the way up from a page below the root: `../` from the search), keeping what the address kept (`?api=` on a local try). */
export function goTo(page: string, query: Record<string, string>, base = ''): void {
  const keep = window.Akoste && window.Akoste.keep ? window.Akoste.keep.slice(1) + '&' : '';
  location.href = `${base}${page}/?${keep}${new URLSearchParams(query)}`;
}
