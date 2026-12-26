import { S, words } from '@web/lib/akoste';

/** The lines of a stay's price, each label in the reader's language (the API words them in English), and its total. */
export function StayLedger({ price, currency }: { price: { lines?: any[]; total: number }; currency: string }) {
  const T = words();
  const money = (c: number) => S().money(c, currency, T.locale);
  const label = S().lineLabel as (label: string, locale: string) => string;
  return (
    <table class="ledger-table tabular">
      <tbody>
        {(price.lines || []).map((l, i) => (
          <tr key={i} class={l.for === 'platform' ? 'zero' : ''}>
            <td>{label(l.label, T.locale)}</td>
            <td>{money(l.amount)}</td>
          </tr>
        ))}
        <tr class="total">
          <td>{T.total}</td>
          <td>{money(price.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}
