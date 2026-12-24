import type { ComponentChildren } from 'preact';

import { Alert } from '@web/components/molecules/Alert';

/** The column of a signed-in person's page (`.account-col`): the alert box, then the page. */
export function AccountColumn({ children }: { children: ComponentChildren }) {
  return (
    <div class="account-col">
      <Alert />
      {children}
    </div>
  );
}
