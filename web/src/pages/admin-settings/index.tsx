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
    title: 'Cadres proposés',
    lede: "Les cadres que des hôtes ont proposés et que la liste n'a pas. Une décision vaut pour toutes les annonces qui ont proposé les mêmes mots, et l'hôte reçoit un e-mail.",
  },
  en: {
    title: 'Proposed settings',
    lede: 'The settings hosts proposed that the list lacks. A decision holds for every listing that proposed the same words, and the host is emailed.',
  },
};

type Family = { family: string; label: string; settings: { name: string; label: string }[] };
type Proposal = {
  id: string;
  wording: string;
  family: string;
  openedAt: string;
  listings: { id: string; title: string }[];
};
type Queue =
  | { kind: 'loading' }
  | { kind: 'refused'; text: string }
  | { kind: 'empty' }
  | { kind: 'read'; items: Proposal[]; families: Family[] };

/**
 * The administrators' queue of proposed settings (the site's former admin-settings.js, ADR 124): each wording hosts proposed that the list
 * lacks, accepted under a search name, a family and its labels, merged into a setting of the list, or refused with a reason the
 * hosts read; each decided at once by the API, for every listing that proposed the same words.
 */
export default function AdminSettingsPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  const T = words();
  const signOut = useSession(state => state.signOut);
  const [queue, setQueue] = useState<Queue>({ kind: 'loading' });
  const [count, setCount] = useState('');
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!auth) return;
    let gone = false;
    setQueue({ kind: 'loading' });
    Promise.all([
      S().call<Proposal[]>('/admin/setting-proposals', { auth }),
      S().call<Family[]>('/listing-settings', { language: T.locale }),
    ]).then(([r, l]) => {
      if (gone) return;
      if (r.status === 401) return signOut();
      if (r.status === 403) return setQueue({ kind: 'refused', text: T.notAnAdmin });
      if (r.status !== 200 || l.status !== 200 || !r.data) return setQueue({ kind: 'refused', text: T.network });
      setCount(fill(T.count, { n: r.data.length }));
      setQueue(r.data.length ? { kind: 'read', items: r.data, families: l.data || [] } : { kind: 'empty' });
    });
    return () => {
      gone = true;
    };
  }, [auth, round, signOut, T]);

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <p class="muted" id="count">
        {count}
      </p>
      <Alert />
      <div id="queue">
        {auth && queue.kind === 'loading' && <ListState kind="loading" text={T.loading} />}
        {queue.kind === 'refused' && <ListState kind="error" text={queue.text} />}
        {queue.kind === 'empty' && <ListState kind="empty" text={T.empty} />}
        {queue.kind === 'read' &&
          queue.items.map(item => (
            <ProposalCard
              key={item.id}
              item={item}
              families={queue.families}
              auth={auth!}
              decided={() => setRound(n => n + 1)}
            />
          ))}
      </div>
    </div>
  );
}

function ProposalCard({
  item,
  families,
  auth,
  decided,
}: {
  item: Proposal;
  families: Family[];
  auth: string;
  decided(): void;
}) {
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  const familyLabel = (families.find(f => f.family === item.family) || { label: item.family }).label;

  const decide = async (act: 'accept' | 'merge' | 'refuse', form: HTMLFormElement) => {
    const v = (name: string) => valueOf(form, name);
    const body =
      act === 'accept'
        ? { name: v('name'), family: v('family'), labels: { fr: v('fr'), en: v('en') } }
        : act === 'merge'
          ? { into: v('into') }
          : { reason: v('reason') };
    const made = await command(`/admin/setting-proposals/${encodeURIComponent(item.id)}/${act}`, { body, auth });
    if (!made) return;
    const setting = act === 'accept' ? v('name') : act === 'merge' ? v('into') : '';
    show(
      'ok',
      fill(T[act === 'accept' ? 'accepted' : act === 'merge' ? 'merged' : 'refused'], {
        wording: item.wording,
        setting,
      }),
    );
    decided();
  };

  return (
    <section class="auth-card listing-card">
      <div class="one-head">
        <div>
          <h2>{item.wording}</h2>
          <p class="muted">
            {fill(T.openedOn, { when: S().when(item.openedAt, T.locale) })} · {T.family} : {familyLabel}
          </p>
        </div>
      </div>
      <p class="muted small">{T.listings}</p>
      <ul class="doc-list">
        {item.listings.map(x => (
          <li key={x.id}>
            <a href={`../../listing/${S().keep}#${encodeURIComponent(x.id)}`}>{x.title}</a>
          </li>
        ))}
      </ul>
      <DecisionForm
        summary={T.accept}
        act="accept"
        label={T.acceptBtn}
        primary
        onDecide={form => decide('accept', form)}
      >
        <div class="field">
          <label>{T.name}</label>
          <input name="name" maxLength={40} required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder={T.namePlaceholder} />
        </div>
        <div class="field">
          <label>{T.family}</label>
          <select name="family">
            {families.map(f => (
              <option
                key={f.family}
                value={f.family}
                selected={f.family === item.family}
                // The family the host gave is the one a reset of the form comes back to, as the site's attribute said.
                ref={option => {
                  if (option) option.defaultSelected = f.family === item.family;
                }}
              >
                {f.label}
              </option>
            ))}
          </select>
        </div>
        <div class="field">
          <label>{T.labelFr}</label>
          <input name="fr" maxLength={40} required defaultValue={item.wording} />
        </div>
        <div class="field">
          <label>{T.labelEn}</label>
          <input name="en" maxLength={40} required />
        </div>
      </DecisionForm>
      <DecisionForm summary={T.merge} act="merge" label={T.mergeBtn} onDecide={form => decide('merge', form)}>
        <div class="field">
          <label>{T.into}</label>
          <select name="into">
            {families.map(f => (
              <optgroup key={f.family} label={f.label}>
                {f.settings.map(x => (
                  <option key={x.name} value={x.name}>
                    {x.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </DecisionForm>
      <DecisionForm summary={T.refuse} act="refuse" label={T.refuseBtn} onDecide={form => decide('refuse', form)}>
        <div class="field">
          <label>{T.reason}</label>
          <textarea name="reason" rows={3} maxLength={500} required />
        </div>
        <p class="muted small">{T.reasonHint}</p>
      </DecisionForm>
    </section>
  );
}
