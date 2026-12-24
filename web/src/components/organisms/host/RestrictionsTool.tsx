import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

type Night = {
  date: string;
  source?: string;
  restrictions?: {
    minNightsFromArrival?: number | null;
    closedToArrival?: boolean;
    closedToDeparture?: boolean;
  } | null;
};

/** A day from today, as the site's form proposes it (YYYY-MM-DD). */
const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * The restrictions of the nights (the hotel-distribution storm): the least stay from an arrival night, closed to arrival and to
 * departure, read on the listing's calendar for the next 60 days (GET /listings/{id}/calendar), with the nights a hotel's channel
 * manager closed, and set for a range (PUT /listings/{id}/night-restrictions). A stay that does not meet them is refused by the API.
 */
export function RestrictionsTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const R = T.restrictions;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [nights, setNights] = useState<Night[] | null>(null);
  const [drawn, redraw] = useState(0);
  const details = useRef<HTMLDetailsElement>(null);
  const path = '/listings/' + encodeURIComponent(l.id);

  const load = useCallback(async () => {
    const r = await S().call<Night[]>(path + '/calendar?from=' + day(0) + '&to=' + day(60), { auth });
    if (r.status === 200 && Array.isArray(r.data)) {
      setNights(r.data);
      redraw(n => n + 1);
    }
  }, [path, auth]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  if (!nights) return null;

  const label = (night: Night) =>
    [
      night.restrictions && night.restrictions.minNightsFromArrival
        ? fill(R.min, { n: night.restrictions.minNightsFromArrival })
        : '',
      night.restrictions && night.restrictions.closedToArrival ? R.cta : '',
      night.restrictions && night.restrictions.closedToDeparture ? R.ctd : '',
      night.source === 'channel' ? R.channel : '',
    ]
      .filter(Boolean)
      .join(' · ');
  const marked = nights.filter(night => night.restrictions || night.source === 'channel');

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    void run(async () => {
      hide();
      const made = await command(path + '/night-restrictions', {
        method: 'PUT',
        body: {
          from: field('from').value,
          to: field('to').value,
          minNightsFromArrival: field('minNights').value ? Number(field('minNights').value) : null,
          closedToArrival: field('cta').checked,
          closedToDeparture: field('ctd').checked,
        },
        auth,
      });
      if (!made) return;
      if (details.current) details.current.open = true;
      await load();
      show('ok', R.saved);
    });
  };

  return (
    <details ref={details}>
      <summary>
        {R.title} <span class="muted small">· {marked.length ? fill(R.count, { n: marked.length }) : R.none}</span>
      </summary>
      <p class="muted small">{R.hint}</p>
      {marked.length > 0 && (
        <table class="ledger-table tabular">
          <tbody>
            {marked.map(night => (
              <tr key={night.date}>
                <td>{S().day(night.date, T.locale)}</td>
                <td>{label(night)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form class="report-form" noValidate key={drawn} onSubmit={submit}>
        <div class="two">
          <div class="field">
            <label>{R.from}</label>
            <input type="date" name="from" defaultValue={day(0)} required />
          </div>
          <div class="field">
            <label>{R.to}</label>
            <input type="date" name="to" defaultValue={day(1)} required />
          </div>
        </div>
        <div class="field">
          <label>{R.minNights}</label>
          <input type="number" name="minNights" min="1" max="365" />
        </div>
        <label class="check">
          <input type="checkbox" name="cta" /> {R.closedToArrival}
        </label>
        <label class="check">
          <input type="checkbox" name="ctd" /> {R.closedToDeparture}
        </label>
        <Button class="pill-btn" type="submit" busy={saving}>
          {R.save}
        </Button>
      </form>
    </details>
  );
}
