import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { DecisionForm, valueOf } from '@web/components/molecules/DecisionForm';
import { ListState } from '@web/components/molecules/ListState';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedIn } from '@web/hooks/useSignedIn';
import { fill, lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Signalements et contestations',
    lede: 'Chaque décision est expliquée par une note, envoyée à la personne concernée et à ceux qui ont signalé. Une contestation est examinée par un autre administrateur que celui qui a décidé.',
    appeals: 'Contestations à examiner',
    reports: 'Signalements ouverts',
  },
  en: {
    title: 'Reports and appeals',
    lede: 'Every decision is explained by a note, sent to the person concerned and to those who reported. An appeal is reviewed by another administrator than the one who decided.',
    appeals: 'Appeals to review',
    reports: 'Open reports',
  },
};

type Report = { id: string; kind: string; subjectId: string; createdAt: string; reason: string; details?: string };
type Appeal = {
  reportId: string;
  kind: string;
  subjectId: string;
  madeAt: string;
  decidedAt: string;
  decisionNote: string;
  reason: string;
};
type Queues =
  { kind: 'loading' } | { kind: 'refused'; text: string } | { kind: 'read'; reports: Report[]; appeals: Appeal[] };

/**
 * The administrators' moderation queue (the site's former admin-reports.js, ADR 117, ADR 154): the open reports, each upheld or dismissed with
 * a note, and the appeals waiting for an answer, each confirmed or reversed with a note by another administrator than the one who
 * decided. The note is sent to the people the decision concerns: the page says so beside every note.
 */
export default function AdminReportsPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  const T = words();
  const signOut = useSession(state => state.signOut);
  const [queues, setQueues] = useState<Queues>({ kind: 'loading' });
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!auth) return;
    let gone = false;
    setQueues({ kind: 'loading' });
    Promise.all([S().call<Report[]>('/admin/reports', { auth }), S().call<Appeal[]>('/admin/appeals', { auth })]).then(
      ([r, a]) => {
        if (gone) return;
        if (r.status === 401 || a.status === 401) return signOut();
        if (r.status === 403 || a.status === 403) return setQueues({ kind: 'refused', text: T.notAnAdmin });
        if (r.status !== 200 || a.status !== 200) return setQueues({ kind: 'refused', text: T.network });
        setQueues({ kind: 'read', reports: r.data || [], appeals: a.data || [] });
      },
    );
    return () => {
      gone = true;
    };
  }, [auth, round, signOut, T]);

  const reload = () => setRound(n => n + 1);
  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <h2>{copy.appeals}</h2>
      <div id="appeals">
        {auth && queues.kind === 'loading' && <ListState kind="loading" text={T.loading} />}
        {queues.kind === 'read' &&
          (queues.appeals.length ? (
            queues.appeals.map(item => <AppealCard key={item.reportId} item={item} auth={auth!} decided={reload} />)
          ) : (
            <ListState kind="empty" text={T.noAppeal} />
          ))}
      </div>
      <h2>{copy.reports}</h2>
      <div id="reports">
        {auth && queues.kind === 'loading' && <ListState kind="loading" text={T.loading} />}
        {queues.kind === 'refused' && <ListState kind="error" text={queues.text} />}
        {queues.kind === 'read' &&
          (queues.reports.length ? (
            queues.reports.map(item => <ReportCard key={item.id} item={item} auth={auth!} decided={reload} />)
          ) : (
            <ListState kind="empty" text={T.noReport} />
          ))}
      </div>
    </div>
  );
}

/** The decision on a report or an appeal, with its note, said to be sent to the people it concerns. */
function NoteDecision({
  summary,
  act,
  label,
  primary,
  path,
  auth,
  decided,
}: {
  summary: string;
  act: string;
  label: string;
  primary?: boolean;
  path: string;
  auth: string;
  decided(): void;
}) {
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  return (
    <DecisionForm
      summary={summary}
      act={act}
      label={label}
      primary={primary}
      onDecide={async form => {
        const made = await command(path, { body: { note: valueOf(form, 'note') }, auth });
        if (!made) return;
        show('ok', T.done[act]);
        decided();
      }}
    >
      <div class="field">
        <label>
          {T.note}
          <textarea name="note" rows={3} maxLength={500} required />
        </label>
      </div>
      <p class="muted small">{T.noteHint}</p>
    </DecisionForm>
  );
}

const kindOf = (kind: string) => words().kinds[kind] || kind;
const whenOf = (iso: string) => S().when(iso, words().locale);

function ReportCard({ item, auth, decided }: { item: Report; auth: string; decided(): void }) {
  const T = words();
  const path = (act: string) => `/admin/reports/${encodeURIComponent(item.id)}/${act}`;
  return (
    <section class="auth-card listing-card report-item">
      <div class="one-head">
        <div>
          <h3>{kindOf(item.kind)}</h3>
          <p class="muted">
            {fill(T.reportedOn, { when: whenOf(item.createdAt) })} · {item.subjectId}
            {item.kind === 'listing' && (
              <>
                {' · '}
                <a href={`../../listing-history/${S().keep}#${encodeURIComponent(item.subjectId)}`} data-history="">
                  {T.history}
                </a>
              </>
            )}
          </p>
        </div>
      </div>
      <p>{item.reason}</p>
      {item.details && <p class="muted">{item.details}</p>}
      <NoteDecision
        summary={T.uphold}
        act="uphold"
        label={T.upholdBtn}
        primary
        path={path('uphold')}
        {...{ auth, decided }}
      />
      <NoteDecision
        summary={T.dismiss}
        act="dismiss"
        label={T.dismissBtn}
        path={path('dismiss')}
        {...{ auth, decided }}
      />
    </section>
  );
}

function AppealCard({ item, auth, decided }: { item: Appeal; auth: string; decided(): void }) {
  const T = words();
  const path = (act: string) => `/admin/reports/${encodeURIComponent(item.reportId)}/${act}`;
  return (
    <section class="auth-card listing-card appeal-item">
      <div class="one-head">
        <div>
          <h3>{kindOf(item.kind)}</h3>
          <p class="muted">
            {fill(T.appealedOn, { when: whenOf(item.madeAt) })} · {item.subjectId}
          </p>
        </div>
      </div>
      <p class="muted small">{fill(T.decision, { when: whenOf(item.decidedAt) })}</p>
      <p>{item.decisionNote}</p>
      <p class="muted small">{T.appealReason}</p>
      <p>{item.reason}</p>
      <NoteDecision
        summary={T.confirm}
        act="appeal/confirm"
        label={T.confirmBtn}
        path={path('appeal/confirm')}
        {...{ auth, decided }}
      />
      <NoteDecision
        summary={T.reverse}
        act="appeal/reverse"
        label={T.reverseBtn}
        primary
        path={path('appeal/reverse')}
        {...{ auth, decided }}
      />
    </section>
  );
}
