import { useEffect, useState } from 'preact/hooks';

import { TripCard } from '@web/components/molecules/TripCard';
import { S, words } from '@web/lib/akoste';
import type { TripSummary } from '@web/lib/trip';

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; trips: TripSummary[] };

/** The trips the account keeps with its group (GET /trips/mine), read each time the list is shown. */
export function TripList({ auth, visit }: { auth: string; visit: number }) {
  const T = words();
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let gone = false;
    setState({ kind: 'loading' });
    S()
      .call<TripSummary[]>('/trips/mine', { auth })
      .catch(() => ({ status: 0, data: null }))
      .then(({ status, data }) => {
        if (gone) return;
        if (status === 401) return void (location.href = '../login/' + S().keep);
        if (status !== 200 || !Array.isArray(data)) return setState({ kind: 'failed' });
        setState({ kind: 'read', trips: data });
      });
    return () => {
      gone = true;
    };
  }, [auth, visit]);
  return (
    <div id="list-body">
      {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
      {state.kind === 'failed' && <p class="alert error">{T.network}</p>}
      {state.kind === 'read' &&
        (state.trips.length ? (
          <ul class="trip-list">
            {state.trips.map(trip => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </ul>
        ) : (
          <p class="muted">{T.none}</p>
        ))}
    </div>
  );
}
