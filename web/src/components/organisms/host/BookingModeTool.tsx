import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHost, type Listing } from '@web/stores/host';

type Advice = { reason: string } | null;

/**
 * The booking mode (the calendar-sync-health storm): instant or on request (PUT /listings/{id}/booking-mode); a listing that
 * follows outside calendars is advised, never made, to take bookings on request. The advice and its reason are the checklist's
 * (GET /listings/{id}/checklist), in the page's language: the page decides nothing. The advice opens the part, unless the host
 * closed it.
 */
export function BookingModeTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const B = T.bookingMode;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const patch = useHost(state => state.patch);
  const [saving, run] = useBusy();
  const [advice, setAdvice] = useState<Advice>(null);
  const [kept, keep] = useState<'1' | '0' | null>(null);
  const [drawn, redraw] = useState(0);
  const request = l.bookingMode === 'request';
  const path = '/listings/' + encodeURIComponent(l.id);

  const load = useCallback(async () => {
    const r = await S().call<{ steps?: { key: string; suggested?: Advice }[] }>(path + '/checklist', {
      auth,
      language: T.locale,
    });
    const step =
      r.status === 200 && r.data && Array.isArray(r.data.steps)
        ? r.data.steps.find(each => each.key === 'rules')
        : null;
    setAdvice(step && step.suggested ? step.suggested : null);
    redraw(n => n + 1);
  }, [path, auth, T.locale]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      const mode = (form.elements.namedItem('mode') as RadioNodeList).value;
      const made = await command(path + '/booking-mode', { method: 'PUT', body: { mode }, auth });
      if (!made) return;
      patch(l.id, { bookingMode: mode });
      keep('1');
      await load();
      show('ok', B.saved);
    });
  };

  return (
    <details
      open={kept === '1' || (Boolean(advice) && kept !== '0')}
      onToggle={e => keep((e.currentTarget as HTMLDetailsElement).open ? '1' : '0')}
    >
      <summary>
        {B.title} <span class="muted small">{request ? B.request : B.instant}</span>
      </summary>
      <p class="alert notice booking-advice" hidden={!advice}>
        <strong>{B.advice}</strong> <span>{advice ? advice.reason : ''}</span>
      </p>
      <form class="inline" key={drawn} onSubmit={submit}>
        <div class="field">
          <label>
            <input type="radio" name="mode" value="instant" defaultChecked={!request} /> {B.instant}
          </label>
          <p class="muted small">{B.instantHint}</p>
        </div>
        <div class="field">
          <label>
            <input type="radio" name="mode" value="request" defaultChecked={request} /> {B.request}
          </label>
          <p class="muted small">{B.requestHint}</p>
        </div>
        <Button class="pill-btn" type="submit" busy={saving}>
          {B.save}
        </Button>
      </form>
    </details>
  );
}
