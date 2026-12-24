import { useCallback, useEffect, useState } from 'preact/hooks';

import { fill, S, words } from '@web/lib/akoste';

type Row = { month: string; source: string; bookings: number; nights: number };

const ORDER = ['hostPage', 'widget', 'search', 'link', 'assistant'];

/**
 * Where the bookings came from: by month, for each source, the confirmed stays and their nights (the direct-channel storm,
 * GET /hosts/me/booking-sources); the months by the day the stay begins.
 */
export function BookingSourcesTool({ auth }: { auth: string }) {
  const T = words();
  const B = T.sources;
  const [read, setRead] = useState<{ year: string; rows: Row[]; at: number } | null>(null);

  const load = useCallback(
    async (year: string) => {
      const r = await S().call<Row[]>('/hosts/me/booking-sources?year=' + encodeURIComponent(year), { auth });
      if (r.status !== 200 || !Array.isArray(r.data)) return setRead(null);
      const rows = r.data;
      setRead(before => ({ year, rows, at: (before?.at ?? 0) + 1 }));
    },
    [auth],
  );
  useEffect(() => {
    void load(String(new Date().getFullYear()));
  }, [load]);
  if (!read) return null;

  const months = [...new Set(read.rows.map(x => x.month))];
  const cell = (month: string, source: string) => {
    const x = read.rows.find(y => y.month === month && y.source === source);
    return x ? (
      <>
        {x.bookings}
        <span class="muted small nights">{fill(B.nights, { n: x.nights })}</span>
      </>
    ) : (
      '—'
    );
  };
  const monthName = (month: string) =>
    new Date(month + '-01T00:00:00').toLocaleDateString(T.locale, { month: 'long', year: 'numeric' });

  return (
    <section class="auth-card" key={read.at}>
      <h2>{B.title}</h2>
      <p class="muted small">{B.explain}</p>
      <form
        class="inline"
        onSubmit={event => {
          event.preventDefault();
          void load(((event.currentTarget as HTMLFormElement).elements.namedItem('year') as HTMLInputElement).value);
        }}
      >
        <div class="field">
          <label for="sources-year">{B.year}</label>
          <input id="sources-year" name="year" type="number" min="2000" max="9998" defaultValue={read.year} />
        </div>
        <button class="pill-btn" type="submit">
          {B.show}
        </button>
      </form>
      {months.length ? (
        <div class="table-scroll" tabIndex={0} role="region" aria-label={B.title}>
          <table class="tabular sources-table">
            <thead>
              <tr>
                <th scope="col">{B.month}</th>
                {ORDER.map(x => (
                  <th scope="col" key={x}>
                    {B.source[x]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map(m => (
                <tr key={m}>
                  <th scope="row">{monthName(m)}</th>
                  {ORDER.map(x => (
                    <td key={x}>{cell(m, x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p class="muted">{B.none}</p>
      )}
    </section>
  );
}
