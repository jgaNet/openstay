import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

type Details = {
  channel?: string | null;
  guestName?: string | null;
  guests?: number | null;
  amount?: number | null;
  currency?: string | null;
  notes?: string | null;
};
type Stay = Details & {
  id: string;
  checkIn: string;
  checkOut: string;
  source: string;
  status: string;
  guestErased?: boolean;
};

/** A day in figures, as api.js writes it (« 18/12/2026 » in French, ADR 185). */
const figures = (iso: string, locale: string): string =>
  (S().figures as (iso: string, locale: string) => string)(iso, locale);

const CHANNELS = ['airbnb', 'bookingCom', 'vrbo', 'phone', 'direct', 'other'];

/** The fields a stay taken elsewhere is completed with: its channel, its guest, what it brought, a note. */
function DetailsFields({ id, stay }: { id: string; stay: Stay | null }) {
  const E = words().elsewhere;
  const v = (name: keyof Details) =>
    stay && stay[name] !== null && stay[name] !== undefined ? String(stay[name]) : '';
  const amount = stay && stay.amount !== null && stay.amount !== undefined ? String(stay.amount / 100) : '';
  return (
    <>
      <div class="two">
        <div class="field">
          <label for={`ch-${id}`}>{E.channel}</label>
          <select id={`ch-${id}`} name="channel">
            <option value="">{E.unknown}</option>
            {CHANNELS.map(c => (
              <option value={c} key={c} {...{ defaultSelected: Boolean(stay && stay.channel === c) }}>
                {E.channels[c]}
              </option>
            ))}
          </select>
        </div>
        <div class="field">
          <label for={`gn-${id}`}>{E.guestName}</label>
          <input id={`gn-${id}`} name="guestName" defaultValue={v('guestName')} maxLength={100} />
        </div>
      </div>
      <div class="two">
        <div class="field">
          <label for={`gs-${id}`}>{E.guests}</label>
          <input id={`gs-${id}`} name="guests" type="number" min="1" defaultValue={v('guests')} />
        </div>
        <div class="field">
          <label for={`am-${id}`}>{E.amount}</label>
          <input id={`am-${id}`} name="amount" type="number" min="0" step="0.01" defaultValue={amount} />
        </div>
        <div class="field">
          <label for={`cu-${id}`}>{E.currency}</label>
          <input id={`cu-${id}`} name="currency" defaultValue={v('currency')} maxLength={3} placeholder="EUR" />
        </div>
      </div>
      <div class="field">
        <label for={`no-${id}`}>{E.notes}</label>
        <textarea id={`no-${id}`} name="notes" rows={2} defaultValue={v('notes')} />
      </div>
    </>
  );
}

/** What the form says, each field null when left empty: completing a stay with an empty field clears it. */
function detailsOf(form: HTMLFormElement): Details {
  const raw = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
  const text = (name: string) => raw(name).trim() || null;
  const number = (name: string) => (raw(name) === '' ? null : Number(raw(name)));
  const amount = number('amount');
  const currency = text('currency');
  return {
    channel: text('channel'),
    guestName: text('guestName'),
    guests: number('guests'),
    amount: amount === null ? null : Math.round(amount * 100),
    currency: currency && currency.toUpperCase(),
    notes: text('notes'),
  };
}

/** One stay taken elsewhere: its nights, where it came from, and the form that completes it, or cancels one recorded by hand. */
function StayItem({ stay, auth, after }: { stay: Stay; auth: string; after(message: string): Promise<void> }) {
  const T = words();
  const E = T.elsewhere;
  const command = useCommand();
  const hide = useAlert(state => state.hide);
  const [completing, runComplete] = useBusy();
  const [cancelling, runCancel] = useBusy();
  const path = '/outside-stays/' + encodeURIComponent(stay.id);

  const complete = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runComplete(async () => {
      hide();
      const made = await command(path, { method: 'PUT', body: detailsOf(form), auth });
      if (made) await after(E.completed);
    });
  };
  const cancel = () =>
    runCancel(async () => {
      hide();
      if (!confirm(E.confirmCancel)) return;
      const made = await command(path + '/cancel', { method: 'POST', auth });
      if (made) await after(E.cancelled);
    });

  return (
    <li data-stay={stay.id}>
      <strong>
        {figures(stay.checkIn, T.locale)} → {figures(stay.checkOut, T.locale)}
      </strong>{' '}
      <span class="badge">
        {E.mark}
        {stay.channel ? ' · ' + E.channels[stay.channel] : ''}
      </span>{' '}
      <span class="muted small">
        {E.source[stay.source]} · {E.status[stay.status]}
        {stay.guestErased ? ' · ' + E.erased : ''}
      </span>{' '}
      {stay.status !== 'cancelled' && (
        <form class="report-form complete" onSubmit={complete}>
          <DetailsFields id={stay.id} stay={stay} />
          <Button class="pill-btn" type="submit" busy={completing}>
            {E.complete}
          </Button>
          {stay.source === 'recorded' && stay.status === 'active' && (
            <>
              {' '}
              <Button class="pill-btn cancel" busy={cancelling} onClick={cancel}>
                {E.cancel}
              </Button>
            </>
          )}
        </form>
      )}
    </li>
  );
}

/**
 * The stays taken elsewhere (the outside-stays storm): those the outside calendars' events made and those recorded by hand
 * (GET /listings/{id}/outside-stays), each completed with what the host knows (PUT /outside-stays/{id}), one recorded by hand
 * cancelled (POST /outside-stays/{id}/cancel), and a new one recorded by hand (POST /listings/{id}/outside-stays). Every refusal
 * is the API's, by its name.
 */
export function OutsideStaysTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const E = words().elsewhere;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [recording, run] = useBusy();
  const [stays, setStays] = useState<Stay[] | null>(null);
  const [drawn, redraw] = useState(0);
  const details = useRef<HTMLDetailsElement>(null);
  const path = '/listings/' + encodeURIComponent(l.id) + '/outside-stays';

  const load = useCallback(async () => {
    const r = await S().call<Stay[]>(path, { auth });
    if (r.status === 200 && Array.isArray(r.data)) {
      setStays(r.data);
      redraw(n => n + 1);
    }
  }, [path, auth]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  if (!stays) return null;

  const after = async (message: string) => {
    if (details.current) details.current.open = true;
    await load();
    show('ok', message);
  };
  const record = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
      const body: Record<string, unknown> = { from: field('from'), to: field('to') };
      for (const [name, value] of Object.entries(detailsOf(form))) if (value !== null) body[name] = value;
      const made = await command(path, { method: 'POST', body, auth });
      if (made) await after(E.recorded);
    });
  };
  const standing = stays.filter(each => each.status === 'active');

  return (
    <details ref={details}>
      <summary>
        {E.title} <span class="muted small">· {standing.length ? fill(E.count, { n: standing.length }) : E.none}</span>
      </summary>
      <p class="muted small">{E.hint}</p>
      <ul class="calendar-links" key={`stays-${drawn}`}>
        {stays.map(each => (
          <StayItem key={each.id} stay={each} auth={auth} after={after} />
        ))}
      </ul>
      <form class="report-form record" key={`record-${drawn}`} onSubmit={record}>
        <p>
          <strong>{E.record}</strong>
        </p>
        <div class="two">
          <div class="field">
            <label for={`from-${l.id}`}>{E.from}</label>
            <input id={`from-${l.id}`} name="from" type="date" required />
          </div>
          <div class="field">
            <label for={`to-${l.id}`}>{E.to}</label>
            <input id={`to-${l.id}`} name="to" type="date" required />
          </div>
        </div>
        <DetailsFields id={'new-' + l.id} stay={null} />
        <Button class="pill-btn" type="submit" busy={recording}>
          {E.recordIt}
        </Button>
      </form>
    </details>
  );
}
