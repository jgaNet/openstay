import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import type { AlertKind } from '@web/stores/alert';

export type LocalAlertState = { kind: AlertKind | null; message: ComponentChildren; shown: number };

/** The state of an alert box of a part of a page (`#notices-alert`), beside the page's own: what it says, and how to say it. */
export function useLocalAlert() {
  const [state, setState] = useState<LocalAlertState>({ kind: null, message: null, shown: 0 });
  const show = useCallback(
    (kind: AlertKind, message: ComponentChildren) => setState(was => ({ kind, message, shown: was.shown + 1 })),
    [],
  );
  const hide = useCallback(() => setState(was => ({ ...was, kind: null })), []);
  return { state, show, hide };
}

/** An alert box of a part of a page, drawn as the page's own (`.alert`), focused when it says something new. */
export function LocalAlert({ id, state }: { id: string; state: LocalAlertState }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.kind) box.current?.focus?.();
  }, [state.kind, state.shown]);
  return (
    <div
      ref={box}
      id={id}
      class={['alert', state.kind].filter(Boolean).join(' ')}
      role="status"
      aria-live="polite"
      tabIndex={-1}
      hidden={!state.kind}
    >
      {state.kind ? state.message : null}
    </div>
  );
}
