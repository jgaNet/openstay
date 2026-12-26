import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { AccountColumn } from '@web/components/templates/AccountColumn';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

type Invitation = { id: string; name: string; from: string; to: string; members: number };
type State =
  { kind: 'idle' } | { kind: 'error'; message: string } | { kind: 'loading' } | { kind: 'read'; trip: Invitation };

/** The address of a page to sign in or up, keeping what the URL kept and coming back here after. */
const withKeep = (path: string, query: string): string => path + (S().keep ? S().keep + '&' : '?') + query;

/**
 * Joining a trip by its invitation link (the site's former trip-join.js, ADR 179): the link's secret is the hash (#<invitation>); what the
 * trip is (GET /trip-invitations/{invitation}, no sign-in) is shown first, then a signed-in account joins it (POST
 * /trip-invitations/{invitation}/join) and the trip opens. Someone not signed in is sent to sign in and brought back here.
 */
export default function TripJoinPage() {
  const T = words();
  const show = useAlert(state => state.show);
  const command = useCommand();
  const [busy, run] = useBusy();
  const invitation = decodeURIComponent(location.hash.slice(1));
  const [state, setState] = useState<State>(() =>
    !S().api ? { kind: 'idle' } : invitation ? { kind: 'loading' } : { kind: 'error', message: T.noInvitation },
  );
  useEffect(() => {
    if (!S().api) {
      show('notice', T.prelaunch);
      return;
    }
    if (!invitation) return;
    let gone = false;
    S()
      .call<Invitation>('/trip-invitations/' + encodeURIComponent(invitation))
      .catch(() => ({ status: 0, data: null }))
      .then(({ status, data }) => {
        if (gone) return;
        if (status === 404) setState({ kind: 'error', message: T.invalid });
        else if (status !== 200 || !data) setState({ kind: 'error', message: T.network });
        else setState({ kind: 'read', trip: data });
      });
    return () => {
      gone = true;
    };
  }, []);

  const auth = S().token.get();
  const back = encodeURIComponent(location.pathname + location.hash);
  const join = () =>
    run(async () => {
      const outcome = await command('/trip-invitations/' + encodeURIComponent(invitation) + '/join', { auth });
      if (outcome) location.href = '../' + S().keep + '#' + encodeURIComponent((outcome.result as { id: string }).id);
    });

  return (
    <AccountColumn>
      <div id="join-body" class="auth-card">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {state.kind === 'error' && <p class="alert error">{state.message}</p>}
        {state.kind === 'read' && (
          <>
            <p class="muted">{T.invited}</p> <h1>{state.trip.name}</h1>{' '}
            <p class="lede">
              {fill(T.dates, { from: S().day(state.trip.from, T.locale), to: S().day(state.trip.to, T.locale) })} ·{' '}
              {(state.trip.members > 1 ? T.membersCount[1] : T.membersCount[0]).replace('{n}', state.trip.members)}
            </p>{' '}
            <p>{T.what}</p>{' '}
            {auth ? (
              <Button class="pill-btn primary" id="join" busy={busy} onClick={join}>
                {T.join}
              </Button>
            ) : (
              <p class="actions">
                <a class="pill-btn primary" href={withKeep('../../login/', 'next=' + back)}>
                  {T.signIn}
                </a>{' '}
                <a class="pill-btn" href={withKeep('../../signup/', 'next=' + back)}>
                  {T.signUp}
                </a>
              </p>
            )}
          </>
        )}
      </div>
    </AccountColumn>
  );
}
