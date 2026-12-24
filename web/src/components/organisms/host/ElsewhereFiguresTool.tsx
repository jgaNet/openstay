import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

type Channel = { channel: string; collects: boolean };
type Earning = { month: string; stays: number; amount: number; currency: string };
type Tax = { city: string; month: string; nights: number; guestNights: number; amount: number; currency: string };
type Read = { channels: Channel[]; earnings: Earning[]; taxes: Tax[]; asked: string; at: number };

/**
 * The host's settings and figures for the stays taken elsewhere (the outside-stays storm): which channel collects the tourist
 * tax (GET /hosts/me/channels, PUT /hosts/me/channels/{channel}/tourist-tax), what they earned elsewhere in a year
 * (GET /hosts/me/outside-earnings) and the tourist tax they declare (GET /hosts/me/tourist-tax-to-declare). Below the listings,
 * beside the host's other tools.
 */
export function ElsewhereFiguresTool({ auth }: { auth: string }) {
  const T = words();
  const E = T.elsewhere;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [read, setRead] = useState<Read | null>(null);
  const [gone, setGone] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  const money = (amount: number, currency: string) => S().money(amount, currency, T.locale);

  const load = useCallback(
    async (asked: string) => {
      const q = '?year=' + encodeURIComponent(asked);
      const [channels, earnings, taxes] = await Promise.all([
        S().call<Channel[]>('/hosts/me/channels', { auth }),
        S().call<Earning[]>('/hosts/me/outside-earnings' + q, { auth }),
        S().call<Tax[]>('/hosts/me/tourist-tax-to-declare' + q, { auth }),
      ]);
      if (channels.status !== 200) return setGone(true);
      if (earnings.status === 400) show('error', E.badYear);
      setRead(before => ({
        channels: (channels.data as Channel[]) || [],
        earnings: earnings.status === 200 && earnings.data ? earnings.data : [],
        taxes: taxes.status === 200 && taxes.data ? taxes.data : [],
        asked,
        at: (before?.at ?? 0) + 1,
      }));
    },
    [auth, show, E.badYear],
  );
  useEffect(() => {
    load(String(new Date().getUTCFullYear())).catch(() => {});
  }, [load]);
  if (gone) return null;

  const year = (event: Event) => {
    event.preventDefault();
    if (details.current) details.current.open = true;
    const asked = (
      (event.currentTarget as HTMLFormElement).elements.namedItem('year') as HTMLInputElement
    ).value.trim();
    load(asked).catch(() => show('error', T.network));
  };
  const save = (event: Event) => {
    event.preventDefault();
    if (!read) return;
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      for (const each of read.channels) {
        const collects = (form.elements.namedItem(each.channel) as HTMLInputElement).checked;
        if (collects === each.collects) continue;
        const made = await command('/hosts/me/channels/' + encodeURIComponent(each.channel) + '/tourist-tax', {
          method: 'PUT',
          body: { collects },
          auth,
        });
        if (!made) return;
      }
      if (details.current) details.current.open = true;
      await load(read.asked);
      show('ok', E.channelsSaved);
    });
  };

  return (
    <section class="auth-card elsewhere-figures">
      {read && (
        <details ref={details}>
          <summary>{E.figures}</summary>
          <form class="inline year" key={`year-${read.at}`} onSubmit={year}>
            <div class="field">
              <label for="elsewhere-year">{E.year}</label>
              <input id="elsewhere-year" name="year" defaultValue={read.asked} inputMode="numeric" maxLength={4} />
            </div>
            <button class="pill-btn" type="submit">
              {E.read}
            </button>
          </form>
          <h3>{E.earnings}</h3>
          {read.earnings.length ? (
            <>
              <table class="ledger-table tabular">
                <thead>
                  <tr>
                    <th>{E.month}</th>
                    <th>{E.stays}</th>
                    <th>{E.amount}</th>
                  </tr>
                </thead>
                <tbody>
                  {read.earnings.map((each, i) => (
                    <tr key={i}>
                      <td>{each.month}</td>
                      <td>{each.stays}</td>
                      <td>{money(each.amount, each.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p class="muted small">{E.earningsNote}</p>
            </>
          ) : (
            <p class="muted small">{E.noEarnings}</p>
          )}
          <h3>{E.tax}</h3>
          {read.taxes.length ? (
            <table class="ledger-table tabular">
              <thead>
                <tr>
                  <th>{E.city}</th>
                  <th>{E.month}</th>
                  <th>{E.nights}</th>
                  <th>{E.guestNights}</th>
                  <th>{E.amount}</th>
                </tr>
              </thead>
              <tbody>
                {read.taxes.map((each, i) => (
                  <tr key={i}>
                    <td>{each.city}</td>
                    <td>{each.month}</td>
                    <td>{each.nights}</td>
                    <td>{each.guestNights}</td>
                    <td>{money(each.amount, each.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p class="muted small">{E.noTax}</p>
          )}
          <h3>{E.collects}</h3>
          <p class="muted small">{E.collectsHint}</p>
          <form class="inline channels" key={`channels-${read.at}`} onSubmit={save}>
            {read.channels.map(each => (
              <div class="field" key={each.channel}>
                <label>
                  <input type="checkbox" name={each.channel} defaultChecked={each.collects} />{' '}
                  {E.channels[each.channel] || each.channel}
                </label>
              </div>
            ))}
            <Button class="pill-btn" type="submit" busy={saving}>
              {E.saveChannels}
            </Button>
          </form>
        </details>
      )}
    </section>
  );
}
