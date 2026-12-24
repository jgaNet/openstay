import { useEffect, useRef, useState } from 'preact/hooks';

import { ReservedFeatureItem, type ReservedFeature } from '@web/components/molecules/ReservedFeatureItem';
import { fill, S, words } from '@web/lib/akoste';
import { useSession } from '@web/stores/session';

type Read = { kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; features: ReservedFeature[] };

/** The features reserved now, as anyone reads them (GET /features/reserved), never who funded them. */
export function ReservedFeatures({ onRead }: { onRead: () => void }) {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  useEffect(() => {
    void (async () => {
      const r = await S().call<ReservedFeature[]>('/features/reserved');
      setRead(r.status !== 200 || !Array.isArray(r.data) ? { kind: 'failed' } : { kind: 'read', features: r.data });
      onRead();
    })();
  }, []);
  const T = words();
  return (
    <div id="reserved">
      {read.kind === 'loading' && <p class="muted">{T.loading}</p>}
      {read.kind === 'failed' && <p class="alert error">{T.network}</p>}
      {read.kind === 'read' &&
        (read.features.length ? (
          <ul class="feature-list">
            {read.features.map((f, i) => (
              <ReservedFeatureItem key={i} feature={f} />
            ))}
          </ul>
        ) : (
          <div class="empty">
            <p>{T.empty}</p>
          </div>
        ))}
    </div>
  );
}

type Mine =
  | { kind: 'hidden' }
  | { kind: 'failed' }
  | { kind: 'read'; features: ReservedFeature[]; organisations: Map<string, string> };

/**
 * The reservations the signed-in account benefits from (GET /features/mine), and which of its own each names: under #mine,
 * where a reservation's notice sends its beneficiaries. Read once the reserved features are; signed out, nothing.
 */
export function MyReservedFeatures({ start, title }: { start: boolean; title: string }) {
  const [mine, setMine] = useState<Mine>({ kind: 'hidden' });
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!start) return;
    const auth = S().token.get();
    if (!auth) return;
    void (async () => {
      const [r, o] = await Promise.all([
        S().call<ReservedFeature[]>('/features/mine', { auth }),
        S().call<{ id: string; name: string }[]>('/organisations/mine', { auth }),
      ]);
      if (r.status === 401) return useSession.getState().signOut(false);
      if (r.status !== 200 || !Array.isArray(r.data)) return setMine({ kind: 'failed' });
      const organisations = new Map(o.status === 200 && Array.isArray(o.data) ? o.data.map(x => [x.id, x.name]) : []);
      setMine({ kind: 'read', features: r.data, organisations });
    })();
  }, [start]);
  useEffect(() => {
    if (mine.kind === 'read' && location.hash === '#mine') section.current?.scrollIntoView();
  }, [mine]);
  const T = words();
  const named = (b: { kind: string; id: string }, organisations: Map<string, string>) =>
    b.kind === 'account'
      ? T.yourAccount
      : organisations.has(b.id)
        ? fill(T.organisationNamed, { name: organisations.get(b.id) ?? '' })
        : T.yourOrganisation;
  return (
    <section id="mine" aria-labelledby="mine-title" hidden={mine.kind === 'hidden'} ref={section}>
      <h2 id="mine-title">{title}</h2>
      <div id="mine-list">
        {mine.kind === 'failed' && <p class="alert error">{T.network}</p>}
        {mine.kind === 'read' &&
          (mine.features.length ? (
            <>
              <ul class="feature-list">
                {mine.features.map((f, i) => (
                  <ReservedFeatureItem key={i} feature={f}>
                    <p class="muted">
                      {fill(T.reservedTo, {
                        who: (f.beneficiaries ?? []).map(b => named(b, mine.organisations)).join(', '),
                      })}
                    </p>
                  </ReservedFeatureItem>
                ))}
              </ul>
              <p class="muted small">{T.extendHow}</p>
            </>
          ) : (
            <div class="empty">
              <p>{T.noneMine}</p>
            </div>
          ))}
      </div>
    </section>
  );
}
