import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';

export type PageTab = { id: string; name: string; panel: ComponentChildren };

/**
 * A page cut into parts shown one at a time, so that a phone scrolls through one part instead of all of them (the ARIA tabs
 * pattern: ← → Home End move between them). Every panel stays drawn and only the chosen one shows, so a form keeps what was typed
 * in it when the person looks at another part. `onChange` hears the part chosen.
 */
export function PageTabs({
  label,
  tabs,
  prefix,
  initial,
  onChange,
}: {
  label: string;
  tabs: PageTab[];
  /** Names the tabs and panels' ids: `<prefix>-tab-<id>`, `<prefix>-panel-<id>`. */
  prefix: string;
  initial?: string;
  onChange?: (id: string) => void;
}) {
  const [chosen, setChosen] = useState(initial ?? tabs[0]?.id);
  const bar = useRef<HTMLDivElement>(null);
  const pick = (id: string, focus = false) => {
    setChosen(id);
    onChange?.(id);
    if (focus) bar.current?.querySelector<HTMLElement>(`#${prefix}-tab-${id}`)?.focus();
  };
  const key = (e: KeyboardEvent) => {
    const at = tabs.findIndex(tab => tab.id === chosen);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(tabs[(to + tabs.length) % tabs.length].id, true);
  };
  return (
    <>
      <div class="page-tabs" role="tablist" aria-label={label} ref={bar} onKeyDown={key}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.id}`}
            data-tab={tab.id}
            aria-controls={`${prefix}-panel-${tab.id}`}
            aria-selected={tab.id === chosen ? 'true' : 'false'}
            tabIndex={tab.id === chosen ? 0 : -1}
            onClick={() => pick(tab.id)}
          >
            {tab.name}
          </button>
        ))}
      </div>
      {tabs.map(tab => (
        <div
          key={tab.id}
          class="page-panel"
          role="tabpanel"
          id={`${prefix}-panel-${tab.id}`}
          aria-labelledby={`${prefix}-tab-${tab.id}`}
          hidden={tab.id !== chosen}
        >
          {tab.panel}
        </div>
      ))}
    </>
  );
}
