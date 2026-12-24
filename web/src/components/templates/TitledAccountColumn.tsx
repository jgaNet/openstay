import type { ComponentChildren } from 'preact';

import { Alert } from '@web/components/molecules/Alert';

/** The column of an account page whose title and lede come before its alert box (`.account-col`: h1, lede, `#alert`, the page). */
export function TitledAccountColumn({
  title,
  lede,
  children,
}: {
  title: ComponentChildren;
  lede: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <div class="account-col">
      <h1>{title}</h1>
      <p class="lede">{lede}</p>
      <Alert />
      {children}
    </div>
  );
}
