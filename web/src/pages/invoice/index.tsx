import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { InvoiceSheet, type InvoiceDocument } from '@web/components/organisms/InvoiceSheet';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    back: '← Retour à la réservation',
    print: 'Imprimer ou enregistrer en PDF',
    title: 'Facture',
    loading: 'Chargement…',
  },
  en: { back: '← Back to the booking', print: 'Print or save as PDF', title: 'Invoice', loading: 'Loading…' },
};

type Read = { kind: 'loading' } | { kind: 'none' } | { kind: 'read'; sheets: InvoiceDocument[] };

/**
 * The invoice of a stay (the site's former invoice.js, ADR 149): the host's invoice to the traveller and its credit notes
 * (GET /bookings/{id}/invoice), each a printed sheet the browser saves as a PDF. The page decides nothing.
 */
export default function InvoicePage() {
  const copy = COPY[lang()];
  const show = useAlert(state => state.show);
  const [read, setRead] = useState<Read>(S().api ? { kind: 'loading' } : { kind: 'none' });
  const bookingId = S().params.get('booking') || '';
  const up = document.documentElement.lang === 'en' ? '../../' : '../';
  const toLogin = () => (location.href = up + 'login/' + S().keep);
  useEffect(() => {
    const T = words();
    if (!S().api) return show('notice', T.prelaunch);
    const auth = S().token.get();
    if (!auth) return void toLogin();
    void (async () => {
      const r = await S().call<InvoiceDocument>('/bookings/' + encodeURIComponent(bookingId) + '/invoice', { auth });
      if (r.status === 401) {
        useSession.getState().signOut(false);
        return void toLogin();
      }
      if (r.status !== 200 || !r.data) {
        setRead({ kind: 'none' });
        return show('error', T.notFound);
      }
      const inv = r.data;
      if (inv.status !== 'issued') {
        setRead({ kind: 'none' });
        return show('notice', T.awaiting);
      }
      const notes = (inv.creditNotes || []).filter(n => n.status === 'issued');
      // The invoice as it stands, its credit notes, then the invoices a correction replaced, which stay readable.
      setRead({ kind: 'read', sheets: [inv, ...notes, ...(inv.replaced || [])] });
    })().catch(() => {
      setRead({ kind: 'none' });
      show('error', T.network);
    });
  }, []);
  // The booking it is for keeps the booking (the page in the other language keeps it too: nav.js).
  const back = S().api ? `${up}bookings/${S().keep}#${encodeURIComponent(bookingId)}` : `${up}bookings/`;
  return (
    <div class="invoice-col">
      <Alert />
      <div class="invoice-tools no-print">
        <a class="back" id="back" href={back}>
          {copy.back}
        </a>
        <button
          class="pill-btn primary"
          id="print"
          type="button"
          hidden={read.kind !== 'read'}
          onClick={() => window.print()}
        >
          {copy.print}
        </button>
      </div>
      <h1 class="sr-only">{copy.title}</h1>
      <div id="documents">
        {read.kind === 'loading' && <p class="muted">{copy.loading}</p>}
        {read.kind === 'read' && read.sheets.map((d, i) => <InvoiceSheet key={i} document={d} />)}
      </div>
    </div>
  );
}
