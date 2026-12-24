import { useEffect } from 'preact/hooks';

import { S, toLogin, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

/**
 * The token of a page for a signed-in person, as every such page of the site begins: with no API configured, the page says
 * pre-launch and sends nothing; with nobody signed in, it goes to the sign-in page. Answers the token, or null while there is none.
 */
export function useSignedIn(): string | null {
  const token = useSession(state => state.token);
  const show = useAlert(state => state.show);
  const configured = Boolean(S().api);
  useEffect(() => {
    if (!configured) show('notice', words().prelaunch);
    else if (!token) toLogin();
  }, [configured, token, show]);
  return configured ? token : null;
}
