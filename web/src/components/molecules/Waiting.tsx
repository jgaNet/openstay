import type { ComponentChildren } from 'preact';

import { Spinner } from '@web/components/atoms/Spinner';

/** A message of the page that says what it waits for, with the wheel (api.js's `waiting`). */
export function Waiting({ children, extra }: { children: ComponentChildren; extra?: string }) {
  return (
    <p class={'alert notice waiting' + (extra ? ' ' + extra : '')} role="status">
      <Spinner />
      {children}
    </p>
  );
}
