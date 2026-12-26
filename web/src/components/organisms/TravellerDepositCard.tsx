import { useEffect, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/molecules/BusyButton';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { depositSaid, type StayDeposit } from '@web/lib/stayDeposit';
import { useAlert } from '@web/stores/alert';

/**
 * An event venue's deposit, for its traveller (the site's former bookings.js): where it is, and, when the card refused it, another card
 * verified and the hold asked again. Hidden until the API answers it.
 */
export function TravellerDepositCard({ bookingId, auth }: { bookingId: string; auth: string }) {
  const [d, setDeposit] = useState<StayDeposit | null>(null);
  const [read, setRead] = useState(0);
  const { show, hide } = useAlert();
  const command = useCommand();
  const path = '/bookings/' + encodeURIComponent(bookingId);
  useEffect(() => {
    S()
      .call<StayDeposit>(path + '/deposit', { auth })
      .then(r => r.status === 200 && r.data && setDeposit(r.data))
      .catch(() => null);
  }, [read]);
  const T = words();
  const D = T.deposit;
  return (
    <section class="auth-card" id="deposit" hidden={!d}>
      {d && (
        <>
          <h3>{D.title}</h3>
          <p>{depositSaid(d)}</p>
          {d.failure && <p class="muted small">{String(D.reason).replace('{reason}', d.failure)}</p>}
          {d.status === 'hold-failed' && (
            <>
              <p class="small">{D.retryNote}</p>
              <div class="actions">
                <BusyButton
                  class="pill-btn"
                  id="another-card"
                  work={async () => {
                    hide();
                    const returnTo = location.pathname + location.search + location.hash;
                    const started = await command('/travellers/me/card-check', {
                      body: { returnTo, another: true },
                      auth,
                    });
                    if (!started) return;
                    const checkUrl = S().followable((started.result as { checkUrl?: string }).checkUrl);
                    if (checkUrl) location.href = checkUrl;
                    else show('error', T.network);
                  }}
                >
                  {D.anotherCard}
                </BusyButton>
                <BusyButton
                  class="pill-btn primary"
                  id="retry-hold"
                  work={async () => {
                    hide();
                    const made = await command(path + '/deposit/hold', { body: {}, auth });
                    if (!made) return;
                    const held = (made.result as { status?: string }).status === 'held';
                    show(held ? 'ok' : 'error', held ? D.held : D.failedAgain);
                    setRead(n => n + 1);
                  }}
                >
                  {D.retry}
                </BusyButton>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
