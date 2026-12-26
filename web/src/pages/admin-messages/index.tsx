import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedInReturning } from '@web/hooks/useSignedInReturning';
import { fill, lang, S, words, type Answer } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';
import { useTeamMessages } from '@web/stores/teamMessages';

const COPY = {
  fr: {
    title: "Messages de l'équipe",
    lede: "Écrivez, au nom de l'équipe Akoste, à un compte, à des comptes choisis ou à un groupe. Chaque compte lit le message dans sa conversation avec l'équipe, en est prévenu par e-mail et notification selon ses préférences, et y répond ici.",
    write: 'Écrire',
    conversations: 'Conversations',
  },
  en: {
    title: 'Team messages',
    lede: 'Write, as the Akoste team, to one account, to chosen accounts or to a group. Each account reads the message in its conversation with the team, is told by email and notification under its preferences, and answers there, which you read here.',
    write: 'Write',
    conversations: 'Conversations',
  },
};

type Audience = { kind: string; accountIds?: string[] };
type Conversation = {
  id: string;
  accountId: string;
  email?: string;
  unread?: number;
  lastMessage: { fromTeam: boolean; sentAt: string; text: string };
};
type Thread = {
  id: string;
  accountId: string;
  email?: string;
  unread?: number;
  messages: { fromTeam: boolean; sentAt: string; text: string }[];
};

/** A refusal every read of the page answers the same way: signed out, or not an administrator. True when it was one. */
function useRefused() {
  const show = useAlert(state => state.show);
  const signOut = useSession(state => state.signOut);
  return useCallback(
    (r: Answer) => {
      if (r.status === 401) return (signOut(), true);
      if (r.status === 403) return (show('error', words().errors?.NotAnAdministrator), true);
      return false;
    },
    [show, signOut],
  );
}

/**
 * The Akoste team's messages (the site's former admin-messages.js, ADR 133), for an administrator: writing to chosen accounts, every host,
 * every traveller or everyone, the number reached read before it is sent and confirmed; the conversations of accounts with the
 * team, one at #<id>, marked read for the team as it is opened and answered as a message to that one account.
 */
export default function AdminMessagesPage() {
  const auth = useSignedInReturning(() => location.pathname + location.hash);
  const copy = COPY[lang()];
  const route = useTeamMessages(state => state.route);
  const openId = useTeamMessages(state => state.openId);

  useEffect(() => {
    if (!auth) return;
    const follow = () => route(decodeURIComponent(location.hash.replace(/^#/, '')) || null);
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [auth, route]);

  return (
    <div class="messages-col">
      <header>
        <h1>{copy.title}</h1>
        <p class="lede muted">{copy.lede}</p>
      </header>
      <Alert />
      <section class="auth-card team-compose" aria-labelledby="compose-title">
        <h2 id="compose-title">{copy.write}</h2>
        <div id="compose">{auth && <Compose auth={auth} />}</div>
      </section>
      <h2 class="team-convos-title">{copy.conversations}</h2>
      <div class={auth && openId ? 'messages has-thread' : 'messages'} id="messages">
        <section id="list" aria-label={copy.conversations}>
          <div id="list-body">{auth && <Conversations auth={auth} />}</div>
        </section>
        <section id="thread">{auth && <ThreadPane auth={auth} />}</section>
      </div>
    </div>
  );
}

// ---- writing ---------------------------------------------------------------------------------------------------------

function Compose({ auth }: { auth: string }) {
  const T = words();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const command = useCommand();
  const refused = useRefused();
  const reloadList = useTeamMessages(state => state.reloadList);
  const kinds = Object.entries(T.audiences as Record<string, string>);
  const [kind, setKind] = useState(kinds[0]?.[0] ?? 'accounts');
  const [chosen, setChosen] = useState<[string, string][]>([]);
  const [said, setSaid] = useState('');
  const [reach, setReach] = useState<number | null>(null);
  const [recount, setRecount] = useState(0);
  const [finding, find] = useBusy();
  const [sending, send] = useBusy();
  const emailInput = useRef<HTMLInputElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);

  const audience = (): Audience =>
    kind === 'accounts' ? { kind: 'accounts', accountIds: chosen.map(([id]) => id) } : { kind };

  // How many accounts the audience holds now: read again whenever it changes, shown before anything is sent.
  useEffect(() => {
    let gone = false;
    setReach(null);
    const a = audience();
    if (a.kind === 'accounts' && !a.accountIds!.length) return void setSaid(T.noneChosen);
    setSaid(T.loading);
    const query = new URLSearchParams({ kind: a.kind });
    if (a.accountIds) query.set('accountIds', a.accountIds.join(','));
    S()
      .call<{ recipients: number; unknown: string[] }>('/team-messages/audience?' + query, { auth })
      .then(r => {
        if (gone) return;
        if (refused(r)) return setSaid('');
        if (r.status !== 200 || !r.data) return setSaid(T.network);
        const n = r.data.recipients;
        setReach(n);
        setSaid(
          (n ? fill(T.reach, { n }) : T.reachNone) +
            (r.data.unknown.length ? ' ' + fill(T.unknownIds, { ids: r.data.unknown.join(', ') }) : ''),
        );
      });
    return () => {
      gone = true;
    };
    // The audience is the kind and the accounts chosen.
  }, [kind, chosen, recount, auth, refused, T]);

  const addAccount = async () => {
    hide();
    const email = emailInput.current!.value.trim();
    if (!email) return;
    const r = await S().call<{ id: string; email: string }>('/admin/accounts?email=' + encodeURIComponent(email), {
      auth,
    });
    if (refused(r)) return;
    if (r.status === 404) return show('error', T.noAccount);
    if (r.status !== 200 || !r.data) return show('error', T.network);
    const { id, email: found } = r.data;
    if (chosen.some(([each]) => each === id)) return show('notice', T.already);
    emailInput.current!.value = '';
    setChosen(list => [...list, [id, found]]);
  };

  return (
    <form
      id="compose-form"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        const text = textArea.current!.value.trim();
        if (!text) return void (show('error', T.errors?.InvalidMessageText), textArea.current!.focus());
        const a = audience();
        if (a.kind === 'accounts' && !a.accountIds!.length)
          return void (show('error', T.noneChosen), emailInput.current!.focus());
        if (reach && !window.confirm(fill(T.confirm, { n: reach }))) return;
        void send(async () => {
          hide();
          const done = await command('/team-messages', { body: { audience: a, text }, auth });
          if (!done) return;
          const result = done.result as { recipients: number; conversationId?: string };
          textArea.current!.value = '';
          setChosen([]);
          show('ok', fill(T.sent, { n: result.recipients }));
          reloadList();
          if (result.conversationId && result.recipients === 1) location.hash = result.conversationId;
          else setRecount(n => n + 1);
        });
      }}
    >
      <fieldset class="setting-family">
        <legend>{T.to}</legend>
        <div class="chips-pick">
          {kinds.map(([value, label], i) => (
            <label class="chip-pick" key={value}>
              <input
                type="radio"
                name="kind"
                value={value}
                defaultChecked={i === 0}
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div id="chosen-box" hidden={kind !== 'accounts'}>
        <div class="field team-find">
          <label for="find-email">{T.email}</label>
          <div class="inline-field">
            <input
              id="find-email"
              type="email"
              autocomplete="off"
              ref={emailInput}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void find(addAccount);
                }
              }}
            />
            <Button class="pill-btn" id="find" busy={finding} onClick={() => void find(addAccount)}>
              {T.add}
            </Button>
          </div>
        </div>
        <ul class="chips-list" id="chosen" aria-live="polite">
          {chosen.map(([id, email]) => (
            <li key={id}>
              {email}{' '}
              <button
                type="button"
                class="linkbtn"
                data-remove={id}
                aria-label={fill(T.remove, { email })}
                onClick={() => {
                  setChosen(list => list.filter(([each]) => each !== id));
                  emailInput.current?.focus();
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div class="field">
        <label for="team-text">{T.text}</label>
        <textarea id="team-text" rows={5} maxLength={2000} aria-describedby="team-text-hint" ref={textArea} />
        <p class="muted small" id="team-text-hint">
          {T.textHint}
        </p>
      </div>
      <p class="muted" id="reach" aria-live="polite">
        {said}
      </p>
      <Button class="pill-btn primary" type="submit" id="send" busy={sending}>
        {reach ? fill(T.send, { n: reach }) : T.sendNone}
      </Button>
    </form>
  );
}

// ---- the conversations -----------------------------------------------------------------------------------------------

type Listed = { kind: 'idle' } | { kind: 'refused' } | { kind: 'failed' } | { kind: 'read'; items: Conversation[] };

function Conversations({ auth }: { auth: string }) {
  const T = words();
  const refused = useRefused();
  const listRound = useTeamMessages(state => state.listRound);
  const openId = useTeamMessages(state => state.openId);
  const [listed, setListed] = useState<Listed>({ kind: 'idle' });

  useEffect(() => {
    if (!listRound) return;
    let gone = false;
    S()
      .call<Conversation[]>('/team-conversations', { auth })
      .then(r => {
        if (gone) return;
        if (refused(r)) return setListed({ kind: 'refused' });
        if (r.status !== 200 || !r.data) return setListed({ kind: 'failed' });
        setListed({ kind: 'read', items: r.data });
      });
    return () => {
      gone = true;
    };
  }, [auth, listRound, refused]);

  if (listed.kind === 'failed') return <p class="alert error">{T.network}</p>;
  if (listed.kind !== 'read') return null;
  if (!listed.items.length)
    return (
      <div class="empty">
        <p>{T.noConversations}</p>
      </div>
    );
  const when = (iso: string) => S().when(iso, T.locale);
  return (
    <ul class="convo-list">
      {listed.items.map(c => {
        const current = c.id === openId;
        return (
          <li key={c.id}>
            <a
              class={'convo-row' + (c.unread ? ' unread' : '') + (current ? ' current' : '')}
              href={'#' + encodeURIComponent(c.id)}
              aria-current={current ? 'page' : undefined}
            >
              <span class="convo-main">
                <b>{c.email || T.noEmail}</b>
                <span class="muted small">
                  {`${c.lastMessage.fromTeam ? T.team : T.account} · ${when(c.lastMessage.sentAt)} · ${c.lastMessage.text.slice(0, 60)}`}
                </span>
              </span>
              {c.unread ? (
                <span class="count-badge" aria-label={fill(T.unreadCount, { n: c.unread })}>
                  {c.unread}
                </span>
              ) : null}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

type Pane =
  | { kind: 'closed' }
  | { kind: 'loading' }
  | { kind: 'refused' }
  | { kind: 'failed'; text: string }
  | { kind: 'read'; thread: Thread };

function ThreadPane({ auth }: { auth: string }) {
  const T = words();
  const refused = useRefused();
  const openId = useTeamMessages(state => state.openId);
  const threadRound = useTeamMessages(state => state.threadRound);
  const reloadList = useTeamMessages(state => state.reloadList);
  const [pane, setPane] = useState<Pane>({ kind: 'closed' });
  const refocus = useRef(false);

  useEffect(() => {
    if (!threadRound) return;
    if (!openId) return setPane({ kind: 'closed' });
    let gone = false;
    setPane({ kind: 'loading' });
    S()
      .call<Thread>('/team-conversations/' + encodeURIComponent(openId), { auth })
      .then(r => {
        if (gone) return;
        if (refused(r)) return setPane({ kind: 'refused' });
        if (r.status === 404) return setPane({ kind: 'failed', text: T.notFound });
        if (r.status !== 200 || !r.data) return setPane({ kind: 'failed', text: T.network });
        const thread = r.data;
        setPane({ kind: 'read', thread });
        if (thread.unread)
          S()
            .call<{ operationId: string }>('/team-conversations/' + encodeURIComponent(openId) + '/read', {
              method: 'POST',
              body: {},
              auth,
            })
            .then(x => (x.status === 202 && x.data ? S().settled(x.data.operationId, auth) : null))
            .then(() => reloadList())
            .catch(() => null);
      });
    return () => {
      gone = true;
    };
  }, [auth, openId, threadRound, refused, reloadList, T]);

  if (pane.kind === 'closed')
    return (
      <div class="thread-empty">
        <p class="muted">{T.pick}</p>
      </div>
    );
  if (pane.kind === 'loading') return <p class="muted">{T.loading}</p>;
  if (pane.kind === 'refused') return null;
  const back = (
    <a class="back thread-back" href="#">
      {T.back}
    </a>
  );
  if (pane.kind === 'failed')
    return (
      <>
        {back}
        <p class="alert error">{pane.text}</p>
      </>
    );
  return (
    <>
      {back}
      <OpenThread thread={pane.thread} auth={auth} refocus={refocus} />
    </>
  );
}

function OpenThread({ thread: c, auth, refocus }: { thread: Thread; auth: string; refocus: { current: boolean } }) {
  const T = words();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const command = useCommand();
  const reloadList = useTeamMessages(state => state.reloadList);
  const reloadThread = useTeamMessages(state => state.reloadThread);
  const [busy, run] = useBusy();
  const box = useRef<HTMLOListElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const when = (iso: string) => S().when(iso, T.locale);

  useEffect(() => {
    box.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    if (refocus.current) {
      refocus.current = false;
      area.current?.focus();
    }
  }, [refocus]);

  return (
    <>
      <div class="thread-head">
        <h2 id="thread-title">{c.email || T.noEmail}</h2>
      </div>
      <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite" ref={box}>
        {c.messages.map((m, i) => {
          const who = m.fromTeam ? T.team : T.account;
          return (
            <li key={i} class={'msg ' + (m.fromTeam ? 'mine' : 'theirs')}>
              <div class="bubble">
                <span class="sr-only">{who + ' :'}</span>
                <p class="msg-text">{m.text}</p>
              </div>
              <div class="msg-meta small muted">
                <span class="who">{who}</span> · <time dateTime={m.sentAt}>{when(m.sentAt)}</time>
              </div>
            </li>
          );
        })}
      </ol>
      <form
        class="composer"
        id="composer"
        noValidate
        ref={composer}
        onSubmit={event => {
          event.preventDefault();
          const text = area.current!.value.trim();
          if (!text) return void (show('error', T.errors?.InvalidMessageText), area.current!.focus());
          void run(async () => {
            hide();
            const done = await command('/team-messages', {
              body: { audience: { kind: 'accounts', accountIds: [c.accountId] }, text },
              auth,
            });
            if (!done) return;
            refocus.current = true;
            reloadList();
            reloadThread();
          });
        }}
      >
        <label class="sr-only" for="composer-text">
          {T.replyLabel}
        </label>
        <textarea
          id="composer-text"
          rows={2}
          maxLength={2000}
          placeholder={T.replyLabel}
          required
          ref={area}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) composer.current?.requestSubmit();
          }}
        />
        <Button class="pill-btn primary" type="submit" busy={busy}>
          {T.reply}
        </Button>
      </form>
    </>
  );
}
