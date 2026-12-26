import { useEffect, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/molecules/BusyButton';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { B } from '@web/lib/myBookings';
import { useAlert } from '@web/stores/alert';

type Instructions = {
  arrivesAt: string;
  timeZone: string;
  instructions?: string | null;
  confirmable?: boolean;
  arrival?: { how: 'confirmed' | 'presumed'; at: string } | null;
};
type Read = { kind: 'hidden' } | { kind: 'notYet' } | { kind: 'read'; a: Instructions };

/**
 * The arrival of a paid stay (ADR 118, the site's former bookings.js): when the traveller may arrive, the host's instructions from the day
 * before (kept for offline), and the confirmation that pays the host. Before the day before, the API refuses it (403).
 */
export function ArrivalCard({ bookingId, auth }: { bookingId: string; auth: string }) {
  const [read, setRead] = useState<Read>({ kind: 'hidden' });
  const [reads, setReads] = useState(0);
  const { show, hide } = useAlert();
  const command = useCommand();
  const path = '/bookings/' + encodeURIComponent(bookingId);
  useEffect(() => {
    B()
      .callKept<Instructions>(path + '/arrival-instructions', { auth })
      .then(r => {
        if (r.status === 403) return setRead({ kind: 'notYet' });
        if (r.status === 200 && r.data) setRead({ kind: 'read', a: r.data });
      })
      .catch(() => null);
  }, [reads]);
  const T = words();
  const A = T.arrival;
  if (read.kind === 'hidden') return <section class="auth-card" id="arrival" hidden />;
  if (read.kind === 'notYet')
    return (
      <section class="auth-card" id="arrival">
        <h3>{A.title}</h3>
        <p class="muted">{A.notYet}</p>
      </section>
    );
  const a = read.a;
  const local = new Intl.DateTimeFormat(T.locale, {
    timeZone: a.timeZone,
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(a.arrivesAt));
  return (
    <section class="auth-card" id="arrival">
      <h3>{A.title}</h3>
      <p>{String(A.from).replace('{when}', local).replace('{zone}', a.timeZone)}</p>
      {a.instructions ? (
        <>
          <h4>{A.instructions}</h4>
          <p class="instructions" style="white-space: pre-line">
            {a.instructions}
          </p>
        </>
      ) : (
        <p class="muted">{A.none}</p>
      )}
      {a.arrival && (
        <p class="alert ok">{String(A[a.arrival.how]).replace('{when}', S().when(a.arrival.at, T.locale))}</p>
      )}
      {a.confirmable && (
        <>
          <p class="muted small confirm-hint">{A.confirmHint}</p>
          <div class="actions">
            <BusyButton
              class="pill-btn primary"
              id="confirm-arrival"
              work={async () => {
                hide();
                const made = await command(path + '/confirm-arrival', { body: {}, auth });
                if (!made) return;
                show('ok', A.done);
                setReads(n => n + 1);
              }}
            >
              {A.confirm}
            </BusyButton>
          </div>
        </>
      )}
    </section>
  );
}
