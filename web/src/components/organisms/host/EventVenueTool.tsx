import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHost, type Listing } from '@web/stores/host';

type EventType = { name: string; label: string };

// The kinds of event Akoste knows (GET /event-types), read once for every listing of the page.
let eventTypes: Promise<EventType[]> | null = null;
const typesOfEvents = (): Promise<EventType[]> =>
  (eventTypes =
    eventTypes ||
    S()
      .call<EventType[]>('/event-types', { language: words().locale })
      .then(r => (r.status === 200 && Array.isArray(r.data) ? r.data : [])));

type Body =
  { venue: true; attendees: number; sleeps: number; eventTypes: string[]; deposit: number } | { venue: false };

/**
 * An event venue (the event-venues storm): a place let by the day, 1 to 3 days, on request, with a deposit held on the renter's
 * card (PUT /listings/{id}/event-venue); a home again on a button.
 */
export function EventVenueTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const E = words().eventVenue;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const patch = useHost(state => state.patch);
  const [types, setTypes] = useState<EventType[] | null>(null);
  const [making, runMake] = useBusy();
  const [leaving, runHome] = useBusy();
  const [drawn, redraw] = useState(0);
  useEffect(() => {
    void typesOfEvents().then(setTypes);
  }, []);
  if (!types) return null;
  const v = l.eventVenue;
  const taken = v ? v.eventTypes : [];

  const send = (run: typeof runMake, body: Body) =>
    run(async () => {
      hide();
      const made = await command('/listings/' + encodeURIComponent(l.id) + '/event-venue', {
        method: 'PUT',
        body,
        auth,
      });
      if (!made) return;
      patch(l.id, {
        eventVenue: body.venue
          ? { attendees: body.attendees, sleeps: body.sleeps, eventTypes: body.eventTypes, deposit: body.deposit }
          : null,
        ...(body.venue ? { bookingMode: 'request' } : {}),
      });
      redraw(n => n + 1);
      show('ok', body.venue ? E.done : E.homeDone);
    });

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    void send(runMake, {
      venue: true,
      attendees: Number(value('attendees')),
      sleeps: Number(value('sleeps') || 0),
      eventTypes: [...form.querySelectorAll<HTMLInputElement>('input[name=eventTypes]:checked')].map(i => i.value),
      deposit: Math.round(Number(value('deposit') || 0) * 100),
    });
  };

  return (
    <details>
      <summary>
        {E.title} <span class="muted small">{v ? E.on : E.off}</span>
      </summary>
      <p class="muted small">{v ? fill(E.explainOn, { n: v.attendees }) : E.explainOff}</p>
      <form class="inline" key={drawn} onSubmit={submit}>
        <div class="field">
          <label for={`attendees-${l.id}`}>{E.attendees}</label>
          <input
            id={`attendees-${l.id}`}
            name="attendees"
            type="number"
            min="1"
            max="10000"
            step="1"
            defaultValue={String(v ? v.attendees : 50)}
          />
        </div>
        <div class="field">
          <label for={`sleeps-${l.id}`}>{E.sleeps}</label>
          <input
            id={`sleeps-${l.id}`}
            name="sleeps"
            type="number"
            min="0"
            max="16"
            step="1"
            defaultValue={String(v ? v.sleeps : 0)}
          />
          <p class="muted small">{E.sleepsNote}</p>
        </div>
        <fieldset class="field">
          <legend>{E.eventTypes}</legend>
          {types.map((t, i) => (
            <Fragment key={t.name}>
              {i > 0 && ' '}
              <label class="check">
                <input type="checkbox" name="eventTypes" value={t.name} defaultChecked={taken.includes(t.name)} />{' '}
                {t.label}
              </label>
            </Fragment>
          ))}
        </fieldset>
        <div class="field">
          <label for={`deposit-${l.id}`}>{E.deposit}</label>
          <input
            id={`deposit-${l.id}`}
            name="deposit"
            type="number"
            min="0"
            max="3000"
            step="1"
            defaultValue={String(v && v.deposit ? v.deposit / 100 : 0)}
          />
          <p class="muted small">{E.depositNote}</p>
        </div>
        <Button class="pill-btn primary" type="submit" busy={making}>
          {v ? E.save : E.make}
        </Button>
        {v && (
          <Button class="pill-btn" data-home="" busy={leaving} onClick={() => send(runHome, { venue: false })}>
            {E.home}
          </Button>
        )}
      </form>
    </details>
  );
}
