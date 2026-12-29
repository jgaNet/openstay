import { useEffect, useRef } from 'preact/hooks';

import { useAlert } from '@web/stores/alert';

/**
 * The page's alert box (`#alert`): what the alert store says, focused when it says something new. A success is focused where the
 * page stands (it is said to a reader all the same, and the change it confirms is in sight): saving a thing far down the page does
 * not take the traveller back to the top. A refusal is scrolled to, to be read.
 */
export function Alert() {
  const { kind, message, shown } = useAlert();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (kind) box.current?.focus?.({ preventScroll: kind !== 'error' });
  }, [kind, shown]);
  return (
    <div
      ref={box}
      id="alert"
      class={['alert', kind].filter(Boolean).join(' ')}
      role="status"
      aria-live="polite"
      tabIndex={-1}
      hidden={!kind}
    >
      {message}
    </div>
  );
}
