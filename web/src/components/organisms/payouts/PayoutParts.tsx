import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/** The colours of a state, borrowed from the bookings' pills: done, waiting, refused. */
export const TONE: Record<string, string> = {
  enabled: 'pay-paid',
  paid: 'pay-paid',
  pending: 'pay-pending',
  disabled: 'ver-refused',
  failed: 'ver-refused',
};

/** A refusal answered at once carries the rule's name; a page that cannot reach the API says so. */
export function failure(data: unknown): string {
  const T = words();
  const error = data && typeof data === 'object' ? (data as { error?: string }).error : undefined;
  if (error) return T.errors?.[error] || fill(T.errors?.unknown ?? '{name}', { name: error });
  return T.network;
}

type Schedule = { schedule: 'daily' | 'weekly' | string; weekday?: string | null };

/** When the host is paid (GET and PUT /hosts/me/payout-schedule): each day, or once a week on a day, asked only then. */
export function ScheduleSection({ auth }: { auth: string }) {
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [read, setRead] = useState<Schedule | null>(null);
  const [weekly, setWeekly] = useState(false);
  useEffect(() => {
    void S()
      .call<Schedule>('/hosts/me/payout-schedule', { auth })
      .then(r => {
        if (r.status !== 200 || !r.data) return;
        setRead(r.data);
        setWeekly(r.data.schedule === 'weekly');
      });
  }, [auth]);

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      const schedule = (form.elements.namedItem('schedule') as RadioNodeList).value;
      const weekday = (form.elements.namedItem('weekday') as HTMLSelectElement).value;
      const outcome = await command('/hosts/me/payout-schedule', {
        method: 'PUT',
        auth,
        body: { schedule, weekday: schedule === 'weekly' ? weekday : null },
      });
      if (outcome) show('success', T.saved);
    });
  };

  return (
    <section class="auth-card" id="schedule" hidden={!read}>
      {read && (
        <>
          <h2>{T.scheduleTitle}</h2>
          <p class="muted small">{T.scheduleNote}</p>
          <form
            id="schedule-form"
            onChange={event =>
              setWeekly(
                ((event.currentTarget as HTMLFormElement).elements.namedItem('schedule') as RadioNodeList).value ===
                  'weekly',
              )
            }
            onSubmit={submit}
          >
            <label class="radio">
              <input type="radio" name="schedule" value="daily" defaultChecked={read.schedule === 'daily'} /> {T.daily}
            </label>
            <label class="radio">
              <input type="radio" name="schedule" value="weekly" defaultChecked={read.schedule === 'weekly'} />{' '}
              {T.weekly}
            </label>
            <label>
              {T.weekday}{' '}
              <select name="weekday" disabled={!weekly}>
                {Object.entries(T.weekdays as Record<string, string>).map(([value, label]) => (
                  <option value={value} key={value} {...{ defaultSelected: read.weekday === value }}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" class="pill-btn" busy={saving}>
              {T.save}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

type Payout = { amount: number; deducted: number; currency: string; status: string; at: string; bookingIds: string[] };
type Debt = {
  currency: string;
  owed: number;
  movements: { kind: string; amount: number; bookingId: string | null; at: string }[];
};

/** A booking's link, by the start of its id. */
function BookingLink({ id }: { id: string }) {
  const T = words();
  return <a href={`${T.bookingsHref}${S().keep}#${encodeURIComponent(id)}`}>{id.slice(0, 8)}</a>;
}

/**
 * What the host owes Akoste (ADR 161), said only when something is owed: a refund granted after a payout, deducted from the next
 * ones. Each currency is its own line, with the movements that made it.
 */
function Owing({ debts }: { debts: Debt[] | undefined }) {
  const T = words();
  const owed = (debts || []).filter(debt => debt.owed > 0);
  if (!owed.length) return null;
  return (
    <div id="debts">
      <h3>{T.debtTitle}</h3>
      <p class="muted small">{T.debtNote}</p>
      {owed.map((debt, i) => (
        <Fragment key={i}>
          <p class="alert notice">{fill(T.debtOwed, { amount: S().money(debt.owed, debt.currency, T.locale) })}</p>
          <ul class="small">
            {debt.movements.map((m, j) => (
              <li key={j}>
                {S().when(m.at, T.locale)} — {T.debtMovements[m.kind] || m.kind},{' '}
                {S().money(m.amount, debt.currency, T.locale)}
                {m.bookingId && (
                  <>
                    {' ('}
                    <BookingLink id={m.bookingId} />)
                  </>
                )}
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </div>
  );
}

/** The payouts Akoste made, with what the host owes Akoste (GET /hosts/me/payouts). */
export function PayoutsSection({ auth }: { auth: string }) {
  const T = words();
  const [read, setRead] = useState<{ items: Payout[]; debts: Debt[] } | null>(null);
  useEffect(() => {
    void S()
      .call<{ items: Payout[]; debts: Debt[] }>('/hosts/me/payouts', { auth })
      .then(r => {
        if (r.status === 200 && r.data) setRead(r.data);
      });
  }, [auth]);
  return (
    <section class="auth-card" id="payouts" hidden={!read}>
      {read && (
        <>
          <h2>{T.payoutsTitle}</h2>
          <p class="muted small">{T.payoutsNote}</p>
          <Owing debts={read.debts} />
          {read.items.length ? (
            <table class="table">
              <thead>
                <tr>
                  <th>{T.columns.at}</th>
                  <th>{T.columns.amount}</th>
                  <th>{T.columns.status}</th>
                  <th>{T.columns.bookings}</th>
                </tr>
              </thead>
              <tbody>
                {read.items.map((p, i) => (
                  <tr key={i}>
                    <td>{S().when(p.at, T.locale)}</td>
                    <td>
                      {S().money(p.amount, p.currency, T.locale)}
                      {p.deducted > 0 && (
                        <>
                          <br />
                          <span class="muted small">
                            {fill(T.deducted, { amount: S().money(p.deducted, p.currency, T.locale) })}
                          </span>
                        </>
                      )}
                    </td>
                    <td>
                      <span class={['pill', TONE[p.status]].filter(Boolean).join(' ')}>
                        {T.payoutStatus[p.status] || p.status}
                      </span>
                    </td>
                    <td class="small">
                      {p.bookingIds.map((id, j) => (
                        <Fragment key={j}>
                          {j > 0 && ', '}
                          <BookingLink id={id} />
                        </Fragment>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p class="muted">{T.noPayouts}</p>
          )}
        </>
      )}
    </section>
  );
}
