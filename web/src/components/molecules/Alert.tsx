import { useEffect, useRef } from 'preact/hooks';

import { useAlert } from '@web/stores/alert';

/** The page's alert box (`#alert`): what the alert store says, focused when it says something new. */
export function Alert() {
  const { kind, message, shown } = useAlert();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (kind) box.current?.focus?.();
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
