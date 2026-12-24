import { useEffect } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

/**
 * As `useSignedIn`, for a page that is come back to after signing in (the site's `login/?next=`): with nobody signed in, it goes
 * to the sign-in page with `next` the page's own path (`back`, its path and maybe its hash), keeping what the URL kept.
 */
export function useSignedInReturning(back: () => string): string | null {
  const token = useSession(state => state.token);
  const show = useAlert(state => state.show);
  const configured = Boolean(S().api);
  useEffect(() => {
    if (!configured) show('notice', words().prelaunch);
    else if (!token) {
      const root = document.querySelector('header.bar')?.getAttribute('data-root') ?? './';
      const keep = S().keep;
      location.href =
        new URL('login/', new URL(root, location.href)).href +
        (keep ? keep + '&' : '?') +
        'next=' +
        encodeURIComponent(back());
    }
    // `back` is read once, when the page finds nobody signed in.
  }, [configured, token, show]);
  return configured ? token : null;
}
