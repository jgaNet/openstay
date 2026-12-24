import { useEffect, useState } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';

type Receipt = { bookingId: string; number: string; kind: string; amount: number; currency?: string; at: string };

/** The receipts of a booking (GET /receipts/mine, those for this one): hidden while it has none. */
export function ReceiptsCard({ bookingId, currency, auth }: { bookingId: string; currency: string; auth: string }) {
  const [mine, setMine] = useState<Receipt[]>([]);
  useEffect(() => {
    S()
      .call<Receipt[]>('/receipts/mine', { auth })
      .then(r => r.status === 200 && Array.isArray(r.data) && setMine(r.data.filter(x => x.bookingId === bookingId)))
      .catch(() => null);
  }, []);
  const T = words();
  return (
    <section class="auth-card" id="receipts" hidden={!mine.length}>
      <h3>{T.receipts}</h3>
      <ul id="receipts-list">
        {mine.map((x, i) => (
          <li key={i}>
            <span class="tabular">N° {x.number}</span> · {T.receiptKind[x.kind] || x.kind} ·{' '}
            <b class="tabular">{S().money(x.amount, x.currency || currency, T.locale)}</b> · {S().when(x.at, T.locale)}
          </li>
        ))}
      </ul>
    </section>
  );
}
