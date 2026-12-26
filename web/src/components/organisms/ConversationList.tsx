import { S, words } from '@web/lib/akoste';
import { useMessages, type InboxConversation, type Row } from '@web/stores/messages';

const INBOX = 'inbox-';

/** How many are unread, on a badge a screen reader reads as such. */
function Unread({ n }: { n: number }) {
  return (
    <span class="count-badge" aria-label={String(words().unreadCount).replace('{n}', String(n))}>
      {n}
    </span>
  );
}

/** The team's inbox, for an administrator (ADR 153): every account's conversation with the team, the latest first. */
function Inbox({ inbox, selected }: { inbox: InboxConversation[]; selected: string }) {
  const T = words();
  const when = (iso: string) => S().when(iso, T.locale);
  const unread = inbox.reduce((sum, c) => sum + (c.unread || 0), 0);
  return (
    <div class="inbox">
      <h2 class="convo-section" id="inbox-title">
        {T.inbox}
        {unread ? (
          <>
            {' '}
            <Unread n={unread} />
          </>
        ) : null}
      </h2>
      {!inbox.length ? (
        <p class="muted small inbox-empty">{T.inboxNone}</p>
      ) : (
        <ul class="convo-list" aria-labelledby="inbox-title">
          {inbox.map(c => {
            const current = selected === INBOX + c.id;
            const last = c.lastMessage;
            return (
              <li key={c.id}>
                <a
                  class={'convo-row' + (c.unread ? ' unread' : '') + (current ? ' current' : '')}
                  href={'#' + INBOX + encodeURIComponent(c.id)}
                  aria-current={current ? 'page' : undefined}
                >
                  <span class="convo-main">
                    <b>{c.email || T.noEmail}</b>
                    <span class="muted small">
                      {last
                        ? `${last.fromTeam ? T.team : T.account} · ${when(last.sentAt)} · ${last.text.slice(0, 60)}`
                        : ''}
                    </span>
                  </span>
                  {c.unread ? <Unread n={c.unread} /> : null}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ConversationRow({ row: c, selected }: { row: Row; selected: string }) {
  const T = words();
  const when = S().when(c.lastMessageAt, T.locale);
  const current = c.id === selected;
  return (
    <li>
      <a
        class={'convo-row' + (c.unread ? ' unread' : '') + (current ? ' current' : '')}
        href={'#' + encodeURIComponent(c.id)}
        aria-current={current ? 'page' : undefined}
      >
        <span class="convo-main">
          <b>{c.team ? T.team : c.name}</b>
          <span class="muted small">{c.team ? when : `${c.other} · ${when}`}</span>
        </span>
        {c.unread ? <Unread n={c.unread} /> : null}
      </a>
    </li>
  );
}

/**
 * The account's conversations (the site's former messages.js), latest first, with what is unread in each, the team's among them; for an
 * administrator, the team's inbox first. An account the team never wrote to writes to it from the link under the list.
 */
export function ConversationList() {
  const view = useMessages(state => state.list);
  const T = words();
  const toTeam = (
    <p class="small team-link">
      <a href="#team">{T.writeTeam}</a>
    </p>
  );
  return (
    <div id="list-body">
      {view.kind === 'failed' && <p class="alert error">{T.network}</p>}
      {view.kind === 'read' && (
        <>
          {view.inbox && <Inbox inbox={view.inbox} selected={view.selected} />}
          {view.inbox && <h2 class="convo-section">{T.mine}</h2>}
          {!view.rows.length ? (
            <>
              <div class="empty">
                <p>{T.none}</p>
                <p class="muted small">{T.noneHint}</p>
                <a class="pill-btn primary" href="../">
                  {T.findOne}
                </a>
              </div>
              {toTeam}
            </>
          ) : (
            <>
              <ul class="convo-list">
                {view.rows.map(row => (
                  <ConversationRow key={row.id} row={row} selected={view.selected} />
                ))}
              </ul>
              {view.toTeam && toTeam}
            </>
          )}
        </>
      )}
    </div>
  );
}
