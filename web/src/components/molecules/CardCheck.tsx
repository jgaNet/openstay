import { useEffect, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/**
 * The traveller's card, verified at the payment provider before a free stay or a venue's deposit, never charged (the free-hosting
 * storm): verified, it says so; else why, and a button that leaves for the provider's page and comes back here.
 */
export function CardCheck({ auth, why }: { auth: string; why: string }) {
  const T = words();
  const [status, setStatus] = useState<'reading' | 'verified' | 'unverified'>('reading');
  const [asked, setAsked] = useState(0);
  const command = useSaidCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  useEffect(() => {
    S()
      .call<any>('/travellers/me/card-check', { auth })
      .then(r => setStatus(r.status === 200 && r.data && r.data.status === 'verified' ? 'verified' : 'unverified'))
      .catch(() => setStatus('unverified'));
  }, [auth, asked]);
  return (
    <div class="card-check" id="card-check">
      {status === 'verified' ? <p class="muted small">{T.card.verified}</p> : null}
      {status === 'unverified' ? (
        <>
          <p class="small">{why}</p>
          <div class="actions">
            <BusyButton
              class="pill-btn"
              id="verify-card"
              work={async () => {
                hide();
                const returnTo = location.pathname + location.search + location.hash;
                const started = await command('/travellers/me/card-check', { body: { returnTo }, auth });
                if (!started) return;
                const result = started.result as any;
                if (result.status === 'verified') return setAsked(n => n + 1);
                const checkUrl = S().followable(result.checkUrl);
                if (!checkUrl) return show('error', T.network);
                location.href = checkUrl;
              }}
            >
              {T.card.verify}
            </BusyButton>
          </div>
        </>
      ) : null}
    </div>
  );
}
