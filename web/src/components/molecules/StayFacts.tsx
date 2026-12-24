/** One fact of a stay: what it is (Arrival), its value (10 Jul 2027), and what qualifies it, muted (from 16:00). */
export interface StayFact {
  term: string;
  value: string;
  notes?: (string | null | undefined)[];
}

/** A stay at a glance (`dl.stay`): its arrival, its departure, its length and who travels, each fact in a box of its own. */
export function StayFacts({ label, facts }: { label: string; facts: StayFact[] }) {
  return (
    <dl class="stay" aria-label={label}>
      {facts.map(fact => (
        <div key={fact.term}>
          <dt>{fact.term}</dt>
          <dd>{fact.value}</dd>
          {(fact.notes ?? []).map(note =>
            note ? (
              <dd key={note} class="muted">
                {note}
              </dd>
            ) : null,
          )}
        </div>
      ))}
    </dl>
  );
}
