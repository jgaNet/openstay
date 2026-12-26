import type { ComponentChildren } from 'preact';

import { S, words } from '@web/lib/akoste';

type Party = { name: string; address: string; registrationNumber?: string; vatNumber?: string; vatMention?: string };

export type InvoiceDocument = {
  kind: 'invoice' | 'credit-note' | string;
  status?: string;
  number: string;
  issuedAt: string;
  seller: Party;
  billedTo: Party;
  stay: { checkIn: string; checkOut: string; guests: number };
  bookingId: string;
  lines: { label: string; amount: number }[];
  total: number;
  currency: string;
  creditedNumber?: string;
  replacesNumber?: string;
  replacedByNumber?: string;
  creditNotes?: InvoiceDocument[];
  replaced?: InvoiceDocument[];
};

function PartyBlock({ title, party, extra }: { title: string; party: Party; extra: ComponentChildren }) {
  return (
    <section class="party">
      <h3>{title}</h3>
      <p>
        <b>{party.name}</b>
      </p>
      <p class="address">{party.address}</p>
      {extra}
    </section>
  );
}

/** One printed sheet of a stay's invoice (the site's former invoice.js, ADR 149): an invoice or a credit note, as the API answers it. */
export function InvoiceSheet({ document: d }: { document: InvoiceDocument }) {
  const T = words();
  const money = (c: number) => S().money(c, d.currency, T.locale);
  const day = (iso: string) => S().day(iso, T.locale);
  const label = (l: string) => T.labels[l] || l;
  const credit = d.kind === 'credit-note';
  // The credit note that cancels an invoice being corrected, rather than one for a refund.
  const cancels = credit && d.lines.length === 1 && d.lines[0].label === 'Cancellation';
  const s = d.seller;
  const name = `${credit ? T.creditNote : T.invoice} ${d.number}`;
  const stay = String(T.stay)
    .replace('{from}', day(d.stay.checkIn))
    .replace('{to}', day(d.stay.checkOut))
    .replace('{guests}', String(d.stay.guests))
    .replace('{booking}', d.bookingId);
  return (
    <article class="invoice-sheet" aria-label={name}>
      <header class="sheet-head">
        <h2>
          {credit ? T.creditNote : T.invoice}{' '}
          <span class="tabular">
            {T.number} {d.number}
          </span>
        </h2>
        <p>
          {T.date} : {day(d.issuedAt.slice(0, 10))}
        </p>
      </header>
      <div class="parties">
        <PartyBlock
          title={T.seller}
          party={s}
          extra={
            <>
              {s.registrationNumber && (
                <p>
                  {T.registration} {s.registrationNumber}
                </p>
              )}
              {s.vatNumber && (
                <p>
                  {T.vatNumber} {s.vatNumber}
                </p>
              )}
            </>
          }
        />
        <PartyBlock
          title={T.billedTo}
          party={d.billedTo}
          extra={
            d.billedTo.vatNumber && (
              <p>
                {T.vatNumber} {d.billedTo.vatNumber}
              </p>
            )
          }
        />
      </div>
      <p class="stay">{stay}</p>
      {credit && d.creditedNumber && (
        <p>{String(cancels ? T.cancels : T.credits).replace('{number}', d.creditedNumber)}</p>
      )}
      {d.replacesNumber && <p class="replaces">{String(T.replaces).replace('{number}', d.replacesNumber)}</p>}
      {d.replacedByNumber && <p class="replaced">{String(T.replacedBy).replace('{number}', d.replacedByNumber)}</p>}
      <table class="invoice-lines">
        <thead>
          <tr>
            <th scope="col">{T.item}</th>
            <th scope="col">{T.amount}</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i}>
              <td>{label(l.label)}</td>
              <td class="tabular">{money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{credit ? T.totalCredit : T.total}</th>
            <td class="tabular">{money(d.total)}</td>
          </tr>
        </tfoot>
      </table>
      <p class="mention">{s.vatMention}</p>
      <p class="muted small sheet-foot">{T.footer}</p>
    </article>
  );
}
