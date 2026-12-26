import { Button } from '@web/components/atoms/Button';
import { BusyButton } from '@web/components/molecules/BusyButton';
import { useBusy } from '@web/hooks/useBusy';
import { S, words } from '@web/lib/akoste';

export type MonthlyDonation = {
  id: string;
  status: string;
  amount: number;
  monthsPaid: number;
  createdAt: string;
  endedAt?: string | null;
  public?: boolean;
  name?: string | null;
  payUrl?: string | null;
};

/** One monthly donation (the site's former donate.js): what it is, paid first, stopped, or given a new amount from the next month. */
export function MonthlyDonationCard({
  donation: m,
  onStop,
  onChange,
}: {
  donation: MonthlyDonation;
  onStop: () => Promise<unknown>;
  onChange: (text: string) => Promise<unknown> | void;
}) {
  const T = words();
  const L = T.labels;
  const [busy, run] = useBusy();
  const day = (iso: string) => S().day(iso.slice(0, 10), T.locale);
  const facts = [
    L.status[m.status] || m.status,
    String(L.monthsPaid).replace('{n}', String(m.monthsPaid)),
    String(L.since).replace('{date}', day(m.createdAt)),
  ];
  if (m.endedAt) facts.push(String(L.ended).replace('{date}', day(m.endedAt)));
  if (m.public && m.name) facts.push(String(L.publicAs).replace('{name}', m.name));
  const ended = m.status === 'stopped' || m.status === 'lapsed' || m.status === 'abandoned';
  const pay = m.status === 'pending' ? S().followable(m.payUrl) : null;
  return (
    <article class="monthly" data-status={m.status}>
      <h3>{String(L.perMonth).replace('{amount}', S().money(m.amount, 'EUR', T.locale))}</h3>
      <p class="muted">{facts.join(' · ')}</p>
      {(pay || !ended) && (
        <div class="actions">
          {pay && (
            <a class="pill-btn primary" href={pay}>
              {L.payFirst}
            </a>
          )}
          {!ended && (
            <BusyButton class="pill-btn" data-stop={m.id} confirm={L.stopConfirm} work={onStop}>
              {L.stop}
            </BusyButton>
          )}
        </div>
      )}
      {m.status === 'active' && (
        <form
          class="inline"
          data-change={m.id}
          onSubmit={e => {
            e.preventDefault();
            const text = (e.currentTarget.elements.namedItem('amount') as HTMLInputElement).value;
            const work = onChange(text);
            if (work) void run(() => work);
          }}
        >
          <div class="field">
            <label for={`amount-${m.id}`}>{L.newAmount}</label>
            <input id={`amount-${m.id}`} name="amount" type="text" inputMode="decimal" required />
          </div>
          <Button class="pill-btn" type="submit" busy={busy}>
            {L.change}
          </Button>
        </form>
      )}
    </article>
  );
}
