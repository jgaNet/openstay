import { useEffect } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

/** The time zones a field offers (`#tz-list`), once in the document, at its end, as the site adds it. */
function timeZoneList(): void {
  if (document.getElementById('tz-list')) return;
  const zones: string[] =
    typeof (Intl as any).supportedValuesOf === 'function' ? (Intl as any).supportedValuesOf('timeZone') : [];
  const list = document.createElement('datalist');
  list.id = 'tz-list';
  for (const zone of zones) {
    const option = document.createElement('option');
    option.value = zone;
    list.appendChild(option);
  }
  document.body.appendChild(list);
}

/**
 * The arrival: the instructions the traveller of a paid stay reads the day before, private (ADR 118,
 * PUT /listings/{id}/arrival-instructions), and the listing's time zone, its country's main zone until the host sets another
 * (PUT /listings/{id}/time-zone).
 */
export function ArrivalTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const A = words().arrival;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [savingText, runText] = useBusy();
  const [savingZone, runZone] = useBusy();
  useEffect(timeZoneList, []);
  const path = '/listings/' + encodeURIComponent(l.id);

  const saveText = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runText(async () => {
      hide();
      const instructions = (form.elements.namedItem('instructions') as HTMLTextAreaElement).value;
      const made = await command(path + '/arrival-instructions', { method: 'PUT', body: { instructions }, auth });
      if (made) show('ok', A.saved);
    });
  };
  const saveZone = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runZone(async () => {
      hide();
      const timeZone = (form.elements.namedItem('timeZone') as HTMLInputElement).value.trim();
      const made = await command(path + '/time-zone', { method: 'PUT', body: { timeZone }, auth });
      if (made) show('ok', A.zoneSaved);
    });
  };

  return (
    <details>
      <summary>
        {A.title} <span class="muted small">{l.arrivalInstructions ? A.set : A.notSet}</span>
      </summary>
      <form class="report-form" data-form="instructions" onSubmit={saveText}>
        <div class="field">
          <label for={`ai-${l.id}`}>{A.instructions}</label>
          <textarea
            id={`ai-${l.id}`}
            name="instructions"
            rows={5}
            maxLength={2000}
            defaultValue={l.arrivalInstructions || ''}
          />
        </div>
        <p class="muted small">{A.hint}</p>
        <Button class="pill-btn" type="submit" busy={savingText}>
          {A.save}
        </Button>
      </form>
      <form class="report-form" data-form="zone" onSubmit={saveZone}>
        <div class="field">
          <label for={`tz-${l.id}`}>{A.zone}</label>
          <input id={`tz-${l.id}`} name="timeZone" list="tz-list" defaultValue={l.timeZone || ''} required />
        </div>
        <p class="muted small">
          {l.timeZoneFrom === 'host' ? A.zoneSet : l.timeZoneFrom === 'location' ? A.zoneFound : A.zoneDefault}
        </p>
        <Button class="pill-btn" type="submit" busy={savingZone}>
          {A.saveZone}
        </Button>
      </form>
    </details>
  );
}
