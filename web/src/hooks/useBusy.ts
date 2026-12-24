import { useCallback, useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/** A piece of work a button starts: `busy` while it runs, and a network failure said in the alert box. */
export function useBusy(): [boolean, (work: () => Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const show = useAlert(state => state.show);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      try {
        await work();
      } catch {
        show('error', words().network);
      } finally {
        setBusy(false);
      }
    },
    [show],
  );
  return [busy, run];
}
