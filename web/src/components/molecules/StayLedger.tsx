import { S, words } from '@web/lib/akoste';

/** The lines of a stay's price as the API words them, and its total (`.ledger-table`, the site's former listing.js and room.js). */
export function StayLedger({ price, currency }: { price: { lines?: any[]; total: number }; currency: string }) {
  const T = words();
  const money = (c: number) => S().money(c, currency, T.locale);
  return (
    <table class="ledger-table tabular">
      <tbody>
        {(price.lines || []).map((l, i) => (
          <tr key={i} class={l.for === 'platform' ? 'zero' : ''}>
            <td>{l.label}</td>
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
