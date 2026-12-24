import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

type Link = { url: string; lastSyncAt?: string | null; reason?: string | null };

/**
 * The outside calendars the listing follows (feature 96, the calendar-sync-health storm): each address, when it was last read,
 * and why its last fetch failed, in words the host can act on (GET /listings/{id}/imported-calendars); the list is replaced at
 * once (PUT /listings/{id}/imported-calendars), one address a line.
 */
export function CalendarsTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const C = T.calendars;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [links, setLinks] = useState<Link[] | null>(null);
  const [drawn, redraw] = useState(0);
  const details = useRef<HTMLDetailsElement>(null);
  const path = '/listings/' + encodeURIComponent(l.id) + '/imported-calendars';

  const load = useCallback(async () => {
    const r = await S().call<Link[]>(path, { auth });
    if (r.status === 200 && Array.isArray(r.data)) {
      setLinks(r.data);
      redraw(n => n + 1);
    }
  }, [path, auth]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  if (!links) return null;

  const failing = links.filter(each => each.reason).length;
  const summary = !links.length
    ? C.none
    : failing
      ? fill(C.failing, { n: failing })
      : fill(C.count, { n: links.length });

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      const urls = (form.elements.namedItem('urls') as HTMLTextAreaElement).value
        .split('\n')
        .map(each => each.trim())
        .filter(Boolean);
      const made = await command(path, { method: 'PUT', body: { urls }, auth });
      if (!made) return;
      if (details.current) details.current.open = true;
      await load();
      show('ok', C.saved);
    });
  };

  return (
    <details ref={details}>
      <summary>
        {C.title} <span class="muted small">· {summary}</span>
      </summary>
      <p class="muted small">{C.hint}</p>
      <ul class="calendar-links">
        {links.map((each, i) => (
          <li key={i}>
            <span class="small calendar-url" title={each.url}>
              {each.url}
            </span>
            <br />
            <span class="muted small">
              {each.lastSyncAt ? fill(C.readAt, { when: S().when(each.lastSyncAt, T.locale) }) : C.neverRead}
            </span>
            {each.reason && <p class="alert error small">{C.reasons?.[each.reason] || each.reason}</p>}
          </li>
        ))}
      </ul>
      <form class="report-form" key={drawn} onSubmit={submit}>
        <div class="field">
          <label for={`cal-${l.id}`}>{C.addresses}</label>
          <textarea id={`cal-${l.id}`} name="urls" rows={3} defaultValue={links.map(each => each.url).join('\n')} />
        </div>
        <Button class="pill-btn" type="submit" busy={saving}>
          {C.save}
        </Button>
      </form>
    </details>
  );
}
