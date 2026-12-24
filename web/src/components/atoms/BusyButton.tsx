import type { ComponentChildren, JSX } from 'preact';

import { useBusy } from '@web/hooks/useBusy';

import { Button } from './Button';

type Props = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  /** The work the button starts; the button shows it is at work until it ends, and a network failure is said in the alert box. */
  work: () => unknown;
  /** Asked first, on the gesture (a confirmation): false, nothing starts. */
  ask?: () => boolean | void;
  children: ComponentChildren;
};

/** A button that starts a piece of work and shows it at work (the site's `busy(button, work)`), each button its own. */
export function BusyButton({ work, ask, children, ...rest }: Props) {
  const [busy, run] = useBusy();
  return (
    <Button
      {...rest}
      busy={busy}
      onClick={() => {
        if (ask && ask() === false) return;
        void run(async () => await work());
      }}
    >
      {children}
    </Button>
  );
}
