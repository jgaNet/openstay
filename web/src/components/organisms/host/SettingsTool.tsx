import { useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

type Family = { family: string; label: string; settings: { name: string; label: string }[] };

// The list and its labels are Akoste's (GET /listing-settings), read once for every listing of the page.
let catalogue: Promise<Family[]> | null = null;
const settingsList = (): Promise<Family[]> =>
  (catalogue =
    catalogue ||
    S()
      .call<Family[]>('/listing-settings', { language: words().locale })
      .then(r => (r.status === 200 && r.data ? r.data : [])));

/**
 * The settings (ADR 122): where the home is and what kind of place it is, from Akoste's closed list, read when the part is
 * opened (PUT /listings/{id}/settings); and a setting the list lacks, proposed in the host's words (ADR 124,
 * POST /listings/{id}/setting-proposals), shown on the listing at once.
 */
export function SettingsTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const G = T.settings;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [chosen, setChosen] = useState(() => new Set(l.settings || []));
  const [families, setFamilies] = useState<Family[] | null>(null);
  const [proposed, setProposed] = useState(l.proposedSettings || []);
  const [saving, runSave] = useBusy();
  const [sending, runSend] = useBusy();
  const ready = useRef(false);
  const count = chosen.size ? fill(G.count, { n: chosen.size }) : G.none;
  const waiting = proposed.map(p => p.wording).join(', ');
  const path = '/listings/' + encodeURIComponent(l.id);

  const opened = async (event: Event) => {
    const details = event.currentTarget as HTMLDetailsElement;
    if (!details.open || ready.current) return;
    ready.current = true;
    details.dataset.ready = '1';
    setFamilies(await settingsList());
  };

  const toggle = (name: string, on: boolean) =>
    setChosen(before => {
      const after = new Set(before);
      if (on) after.add(name);
      else after.delete(name);
      return after;
    });

  const save = () =>
    runSave(async () => {
      hide();
      const made = await command(path + '/settings', { method: 'PUT', body: { settings: [...chosen] }, auth });
      if (made) show('ok', G.saved);
    });

  const propose = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runSend(async () => {
      hide();
      const wording = (form.elements.namedItem('wording') as HTMLInputElement).value.trim();
      const family = (form.elements.namedItem('family') as HTMLSelectElement).value;
      const made = await command(path + '/setting-proposals', { body: { wording, family }, auth });
      if (!made) return;
      setProposed(before => [...before, { wording, family }]);
      form.reset();
      show('ok', G.sent);
    });
  };

  return (
    <details onToggle={opened}>
      <summary>
        {G.title} <span class="muted small">· {count}</span>
      </summary>
      <p class="muted small">{G.hint}</p>
      <div class="setting-families">
        {families ? (
          families.map(f => (
            <fieldset class="setting-family" key={f.family}>
              <legend>{f.label}</legend>
              <div class="chips-pick">
                {f.settings.map(x => (
                  <label class="chip-pick" key={x.name}>
                    <input
                      type="checkbox"
                      value={x.name}
                      defaultChecked={chosen.has(x.name)}
                      onChange={e => toggle(x.name, (e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>{x.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))
        ) : (
          <p class="muted">{T.loading}</p>
        )}
      </div>
      <div class="actions">
        <Button class="pill-btn" busy={saving} onClick={save}>
          {G.save}
        </Button>
      </div>
      <p class="muted small setting-waiting" hidden={!waiting}>
        {G.waiting} <span>{waiting}</span>
      </p>
      <details class="setting-propose">
        <summary class="small">{G.propose}</summary>
        <form class="report-form" onSubmit={propose}>
          <div class="field">
            <label for={`sp-${l.id}`}>{G.wording}</label>
            <input id={`sp-${l.id}`} name="wording" maxLength={40} required />
          </div>
          <div class="field">
            <label for={`sf-${l.id}`}>{G.family}</label>
            <select id={`sf-${l.id}`} name="family" required>
              {(families || []).map(f => (
                <option value={f.family} key={f.family}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <p class="muted small">{G.proposeHint}</p>
          <Button class="pill-btn" type="submit" busy={sending}>
            {G.send}
          </Button>
        </form>
      </details>
    </details>
  );
}
