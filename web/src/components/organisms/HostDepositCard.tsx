import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { BusyButton } from '@web/components/molecules/BusyButton';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { depositSaid, type StayDeposit } from '@web/lib/stayDeposit';
import { useAlert } from '@web/stores/alert';

/**
 * An event venue's deposit, for its host (the site's former request.js): kept without it when the card refused it, or a damage claimed
 * against it in time. Hidden until the API answers it.
 */
export function HostDepositCard({ bookingId, auth }: { bookingId: string; auth: string }) {
  const [deposit, setDeposit] = useState<StayDeposit | null>(null);
  const [read, setRead] = useState(0);
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const path = '/bookings/' + encodeURIComponent(bookingId);
  useEffect(() => {
    S()
      .call<StayDeposit>(path + '/deposit', { auth })
      .then(r => r.status === 200 && r.data && setDeposit(r.data))
      .catch(() => null);
  }, [read]);
  const T = words();
  const D = T.deposit;
  const d = deposit;
  return (
    <section class="auth-card" id="deposit" hidden={!d}>
      {d && (
        <>
          <h2>{D.title}</h2>
          <p>{depositSaid(d)}</p>
          {d.status === 'hold-failed' && (
            <>
              <p class="small">{D.waiveNote}</p>
              <div class="actions">
                <BusyButton
                  class="pill-btn"
                  id="waive"
                  work={async () => {
                    hide();
                    const made = await command(path + '/deposit/waive', { auth });
                    if (!made) return;
                    show('ok', D.waived);
                    setRead(n => n + 1);
                  }}
                >
                  {D.waive}
                </BusyButton>
              </div>
            </>
          )}
          {d.status === 'held' && !d.claimed && (
            <form
              id="damage"
              onSubmit={e => {
                e.preventDefault();
                const form = e.currentTarget;
                void run(async () => {
                  hide();
                  const made = await command(path + '/damage-claims', {
                    body: {
                      amount: Math.round(
                        Number((form.querySelector('#damage-amount') as HTMLInputElement).value) * 100,
                      ),
                      description: (form.querySelector('#damage-description') as HTMLTextAreaElement).value,
                    },
                    auth,
                  });
                  if (!made) return;
                  show('ok', D.claimed);
                  setRead(n => n + 1);
                });
              }}
            >
              <h3>{D.damageTitle}</h3>
              <p class="muted small">{String(D.damageNote).replace('{releaseOn}', S().day(d.releaseOn, T.locale))}</p>
              <div class="field">
                <label for="damage-amount">{D.damageAmount}</label>
                <input id="damage-amount" type="number" min="1" max={String(d.amount / 100)} step="0.01" required />
              </div>
              <div class="field">
                <label for="damage-description">{D.damageDescription}</label>
                <textarea id="damage-description" maxLength={2000} rows={3} required />
              </div>
              <div class="actions">
                <Button class="pill-btn primary" type="submit" busy={busy}>
                  {D.damageSend}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
