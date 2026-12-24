import { useEffect, useState } from 'preact/hooks';

import { NoticeItem, type Notice } from '@web/components/molecules/NoticeItem';
import { useCommand } from '@web/hooks/useCommand';
import { S, toLogin, words } from '@web/lib/akoste';

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; notices: Notice[] };

/**
 * The account's notifications, newest first, the new ones marked (GET /accounts/me/notifications). What the page shows is read:
 * the newest one and every one before it (POST /accounts/me/notifications/read), and the counts of the header read again; the new
 * ones stay marked on this visit.
 */
export function NoticeList({ auth }: { auth: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const command = useCommand();
  useEffect(() => {
    let gone = false;
    (async () => {
      const { status, data } = await S()
        .call<{ notifications?: Notice[]; unread?: number }>('/accounts/me/notifications', { auth })
        .catch(() => ({ status: 0, data: null }));
      if (gone) return;
      if (status === 401) return toLogin();
      if (status !== 200 || !data) return setState({ kind: 'failed' });
      const notices = data.notifications || [];
      setState({ kind: 'read', notices });
      if ((data.unread ?? 0) > 0 && notices.length) {
        await command('/accounts/me/notifications/read', { body: { upTo: notices[0].id }, auth, quiet: true });
        window.dispatchEvent(new Event('akoste:unread-changed'));
      }
    })();
    return () => {
      gone = true;
    };
  }, [auth, command]);
  const T = words();
  return (
    <ol class="notice-list" id="list-body" aria-live="polite">
      {state.kind === 'loading' && <li class="notice-empty">{T.loading}</li>}
      {state.kind === 'failed' && <li class="notice-empty alert error">{T.network}</li>}
      {state.kind === 'read' &&
        (state.notices.length ? (
          state.notices.map(notice => <NoticeItem key={notice.id} notice={notice} />)
        ) : (
          <li class="notice-empty">{T.none}</li>
        ))}
    </ol>
  );
}
