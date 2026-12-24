import { useEffect } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

/** The sign-in page (`loginHref`, from the document), asked to come back to this page once signed in (`next=`). */
export function loginBackHere(loginHref: string): string {
  const here = location.pathname + location.search + location.hash;
  return loginHref + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(here);
}

/**
 * The token of a page for a signed-in person that brings them back to it after signing in (the host's pages): with no API
 * configured, the page says pre-launch and sends nothing; with nobody signed in, it goes to `loginHref` with `next=` this page.
 * Answers the token, or null while there is none.
 */
export function useSignedInBackHere(loginHref: string): string | null {
  const token = useSession(state => state.token);
  const show = useAlert(state => state.show);
  const configured = Boolean(S().api);
  useEffect(() => {
    if (!configured) show('notice', words().prelaunch);
    else if (!token) location.href = loginBackHere(loginHref);
  }, [configured, token, show, loginHref]);
  return configured ? token : null;
}
