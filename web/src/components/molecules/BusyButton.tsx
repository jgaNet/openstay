import type { ComponentChildren, JSX } from 'preact';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';

type Props = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  /** The work the button starts: while it runs the button shows it (api.js's `busy`), a network failure said in the alert box. */
  work: () => Promise<unknown>;
  /** Asked first (`window.confirm`): not confirmed, nothing starts. */
  confirm?: string;
  children: ComponentChildren;
};

/** A button that starts a piece of work and shows it at work until it is done. */
export function BusyButton({ work, confirm, children, ...rest }: Props) {
  const [busy, run] = useBusy();
  return (
    <Button {...rest} busy={busy} onClick={() => (!confirm || window.confirm(confirm)) && void run(work)}>
      {children}
    </Button>
  );
}
