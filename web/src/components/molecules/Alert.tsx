import { useEffect, useRef } from 'preact/hooks';

import { useAlert } from '@web/stores/alert';

/** How long a confirmation stays in sight. */
export const TOAST_MS = 4000;

/** A confirmation (ok, success) is a toast: in front of everything, gone by itself. A refusal or a notice stays in the page. */
const isToast = (kind: string | null) => kind === 'ok' || kind === 'success';

/**
 * The page's alert box (`#alert`): what the alert store says.
 *
 * A confirmation floats in front of everything, a window open included (the top layer, as a popover), takes no click from what is
 * under it, is read aloud by its live region without taking the focus, and goes away after four seconds — unless a newer message
 * took its place. A refusal or a notice stays in the page and is focused, a refusal scrolled to, to be read.
 */
export function Alert() {
  const { kind, message, shown } = useAlert();
  const box = useRef<HTMLDivElement>(null);
  const toast = isToast(kind);
  useEffect(() => {
    const el = box.current;
    if (!el || !kind) return;
    if (!toast) {
      el.focus?.({ preventScroll: kind !== 'error' });
      return;
    }
    if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) el.showPopover();
    const timer = setTimeout(() => {
      if (useAlert.getState().shown === shown) useAlert.getState().hide();
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [kind, shown]);
  useEffect(() => {
    const el = box.current;
    if (el && !toast && typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
  }, [toast]);
  return (
    <div
      ref={box}
      id="alert"
      class={['alert', kind, toast ? 'toast' : null].filter(Boolean).join(' ')}
      role="status"
      aria-live="polite"
      tabIndex={-1}
      hidden={!kind}
      popover={toast ? 'manual' : undefined}
    >
      {message}
    </div>
  );
}
