import { S, words } from '@web/lib/akoste';

export type Line = { label: string; amount: number; for?: string };

/** The lines of a price and its total (`.ledger-table`), each label in the reader's language; the platform's share marked zero. */
export function LedgerTable({ lines, total, currency }: { lines?: Line[]; total: number; currency: string }) {
  const T = words();
  const money = (c: number) => S().money(c, currency, T.locale);
  const label = S().lineLabel as (label: string, locale: string) => string;
  return (
    <table class="ledger-table tabular">
      <tbody>
        {(lines || []).map((l, i) => (
          <tr key={i} class={l.for === 'platform' ? 'zero' : ''}>
            <td>{label(l.label, T.locale)}</td>
            <td>{money(l.amount)}</td>
          </tr>
        ))}
        <tr class="total">
          <td>{T.total}</td>
          <td>{money(total)}</td>
        </tr>
      </tbody>
    </table>
  );
}
