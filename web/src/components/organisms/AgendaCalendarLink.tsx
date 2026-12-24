import { useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { failure, useAgenda } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

/**
 * One link for a calendar application, the entries and every trip (GET /agenda/calendar-link): made on the person's first
 * gesture when there is none yet, as a renewal is (POST /agenda/calendar-link/renew).
 */
export function AgendaCalendarLink({ showLabel }: { showLabel: string }) {
  const T = words();
  const command = useCommand();
  const [url, setUrl] = useState<string | null>(null);
  const hide = () => useAlert.getState().hide();
  const showLink = async (renew: boolean) => {
    const auth = useAgenda.getState().auth;
    if (!auth) return;
    let answer: { result?: unknown; failed?: number } | null = renew
      ? await command('/agenda/calendar-link/renew', { auth })
      : await S()
          .call<{ url: string | null }>('/agenda/calendar-link', { auth })
          .then(
            r => (r.status === 200 ? { result: r.data } : { failed: r.status }),
            () => ({ failed: 0 }),
          );
    if (!answer) return;
    if (answer.failed !== undefined) return void useAlert.getState().show('error', failure(answer.failed));
    // No link yet: the first one is made on the person's gesture, as a renewal is.
    if (!(answer.result as { url?: string }).url) answer = await command('/agenda/calendar-link/renew', { auth });
    const made = answer && (answer.result as { url?: string } | undefined)?.url;
    if (!made) return;
    setUrl(new URL(made, new URL(String(S().api)).origin).href);
    if (renew) useAlert.getState().show('ok', T.calendarRenewed);
  };
  const copy = () => {
    hide();
    const input = document.getElementById('calendar-url') as HTMLInputElement;
    input.select();
    if (!navigator.clipboard) return void useAlert.getState().show('notice', T.copyByHand);
    navigator.clipboard.writeText(input.value).then(
      () => useAlert.getState().show('ok', T.copied),
      () => useAlert.getState().show('notice', T.copyByHand),
    );
  };
  return (
    <div id="calendar-link">
      {url ? (
        <>
          <div class="trip-copy">
            <input type="text" id="calendar-url" readOnly aria-label={T.calendar} value={url} />
            <button type="button" class="pill-btn" data-action="copy" onClick={copy}>
              {T.copy}
            </button>
          </div>{' '}
          <p>
            <a class="pill-btn primary" href={url.replace(/^https?:/, 'webcal:')} data-subscribe>
              {T.subscribe}
            </a>{' '}
            <BusyButton
              class="link-btn"
              data-action="renew"
              ask={() => (hide(), confirm(T.confirmRenew))}
              work={() => showLink(true)}
            >
              {T.renewCalendar}
            </BusyButton>
          </p>{' '}
          <p class="hint">{T.calendarPrivate}</p>
        </>
      ) : (
        <BusyButton class="pill-btn" data-action="show" ask={hide} work={() => showLink(false)}>
          {showLabel}
        </BusyButton>
      )}
    </div>
  );
}
