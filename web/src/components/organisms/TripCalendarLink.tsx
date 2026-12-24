import { useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { copyField } from '@web/components/organisms/TripGroup';
import { S, words } from '@web/lib/akoste';
import type { Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/**
 * The member's own calendar link for the trip (GET /trips/{id}/calendar-link), absolute, with a webcal subscription and Google
 * Calendar's page — first on Android, whose calendar opens no webcal link — and a new one (…/renew).
 */
export function TripCalendarLink({ trip }: { trip: Trip }) {
  const T = words();
  const [url, setUrl] = useState<string | null>(null);
  const path = `/trips/${encodeURIComponent(trip.id)}/calendar-link`;
  const show = async (renew: boolean) => {
    const { command, auth } = useTrip.getState();
    const answer = renew
      ? await command!(path + '/renew', { auth })
      : await S()
          .call<{ url: string }>(path, { auth })
          .then(
            r => (r.status === 200 ? { result: r.data } : null),
            () => null,
          );
    if (!answer) {
      if (!renew) useAlert.getState().show('error', T.network);
      return;
    }
    setUrl(new URL((answer.result as { url: string }).url, new URL(String(S().api)).origin).href);
    if (renew) useAlert.getState().show('ok', T.calendarRenewed);
  };
  const hide = () => useAlert.getState().hide();
  let body;
  if (!url)
    body = (
      <BusyButton class="pill-btn" data-action="calendar" ask={hide} work={() => show(false)}>
        {T.showCalendar}
      </BusyButton>
    );
  else {
    const webcal = url.replace(/^https?:/, 'webcal:');
    // Google Calendar takes a calendar to follow from its own page, which asks once and adds it to every device of the account;
    // it is the way on Android, whose calendar opens no webcal link. Apple's, Outlook and the others take the webcal link.
    const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
    const android = /Android/i.test(navigator.userAgent);
    const subscribe = (
      <a class={`pill-btn${android ? '' : ' primary'}`} data-calendar="webcal" href={webcal}>
        {T.subscribe}
      </a>
    );
    const toGoogle = (
      <a
        class={`pill-btn${android ? ' primary' : ''}`}
        data-calendar="google"
        href={google}
        target="_blank"
        rel="noopener"
      >
        {T.googleCalendar}
      </a>
    );
    body = (
      <>
        <div class="trip-copy">
          <input type="text" id="calendar-url" readOnly aria-label={T.calendar} value={url} />
          <button
            type="button"
            class="pill-btn"
            data-action="copy"
            data-target="calendar-url"
            onClick={() => copyField('calendar-url')}
          >
            {T.copy}
          </button>
        </div>{' '}
        <p class="calendar-subscribe">
          {android ? toGoogle : subscribe} {android ? subscribe : toGoogle}{' '}
          <BusyButton class="link-btn" data-action="renew-calendar" ask={hide} work={() => show(true)}>
            {T.renewCalendar}
          </BusyButton>
        </p>{' '}
        <p class="hint">{T.calendarPrivate}</p>
      </>
    );
  }
  return (
    <section class="trip-section" aria-labelledby="calendar-title">
      <h2 id="calendar-title">{T.calendar}</h2> <p class="muted">{T.calendarHint}</p>{' '}
      <div id="calendar-link">{body}</div>
    </section>
  );
}
