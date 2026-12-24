export type PriceLine = { label: string; amount: number; for?: string };

/**
 * A price line by line, as Akoste answered it (`table`, a quote's or a booking's): each line in the reader's words, marked when it is
 * collected for a third party (`data-for="external"`, the tourist tax), then the total (`#total`) and, in another currency, about how
 * much that is. Every figure is the one answered: nothing is added up here.
 */
export function PriceTable({
  lines,
  total,
  money,
  label,
  indicative,
  words,
}: {
  lines: PriceLine[];
  total: number;
  /** An amount in the minor unit of the price's currency, as the reader's language writes it. */
  money: (minor: number) => string;
  /** A line's label in the reader's words. */
  label: (label: string) => string;
  /** The total in the reader's currency, already written (`about 590,00 CHF`), when it is another. */
  indicative?: string | null;
  words: { line: string; amount: string; total: string; forExternal: string };
}) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">{words.line}</th>
          <th scope="col" class="amount">
            {words.amount}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, index) => (
          <tr key={index} data-for={line.for}>
            <td>
              {label(line.label)}
              {line.for === 'external' ? <span class="tag">{words.forExternal}</span> : null}
            </td>
            <td class="amount">{money(line.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{words.total}</th>
          <td class="amount" id="total">
            {money(total)}
          </td>
        </tr>
        {indicative ? (
          <tr>
            <td />
            <td class="amount muted">{indicative}</td>
          </tr>
        ) : null}
      </tfoot>
    </table>
  );
}
