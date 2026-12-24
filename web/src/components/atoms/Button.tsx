import type { ComponentChildren, JSX } from 'preact';

import { words } from '@web/lib/akoste';

import { Spinner } from './Spinner';

type Props = JSX.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; children: ComponentChildren };

/** A button; at work it shows it, as the site does: disabled, the wheel beside « One moment… », aria-busy for a screen reader. */
export function Button({ busy = false, children, class: className, type = 'button', disabled, ...rest }: Props) {
  return (
    <button
      {...rest}
      type={type}
      class={[className, busy ? 'is-busy' : ''].filter(Boolean).join(' ') || undefined}
      disabled={busy || disabled}
      aria-busy={busy ? 'true' : undefined}
    >
      {busy ? (
        <>
          <Spinner />
          {words().working}
        </>
      ) : (
        children
      )}
    </button>
  );
}
