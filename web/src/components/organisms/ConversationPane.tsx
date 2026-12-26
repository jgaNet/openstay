import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { ConversationMessage, InboxMessage, TeamMessage } from '@web/components/molecules/ConversationMessage';
import { MessageComposer } from '@web/components/molecules/MessageComposer';
import { words } from '@web/lib/akoste';
import { useMessages, write, type Message } from '@web/stores/messages';

/** The messages of the conversation open, the last brought into view each time they are drawn. */
function Thread({ messages, item }: { messages: Message[]; item: (m: Message) => ComponentChildren }) {
  const drawn = useMessages(state => state.drawn);
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    box.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [drawn]);
  return (
    <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite" ref={box}>
      {messages.length ? messages.map(item) : <li class="muted">{words().noMessages}</li>}
    </ol>
  );
}

const Back = () => (
  <a class="back thread-back" href="#">
    {words().back}
  </a>
);

/**
 * The conversation the address names (the site's former messages.js): one with a host or a traveller, the one with the Akoste team, one of
 * the team's inbox for an administrator, or a first message about a listing; nothing chosen, an invitation to choose.
 */
export function ConversationPane() {
  const { pane, opened, drawn, me, team } = useMessages();
  const T = words();
  if (pane.kind === 'empty')
    return (
      <section id="thread">
        <div class="thread-empty">
          <p class="muted">{T.pick}</p>
        </div>
      </section>
    );
  if (pane.kind === 'loading')
    return (
      <section id="thread">
        <p class="muted">{T.loading}</p>
      </section>
    );
  if (pane.kind === 'failed')
    return (
      <section id="thread">
        <Back />
        <p class="alert error">{pane.text}</p>
      </section>
    );
  if (pane.kind === 'compose')
    return (
      <section id="thread">
        <Back />
        <div class="thread-head">
          <h2>{pane.title}</h2>
          <p class="muted small">{T.firstMessage}</p>
        </div>
        <MessageComposer key={opened} files={false} send={write} />
      </section>
    );
  if (pane.kind === 'team')
    return (
      <section id="thread">
        <Back />
        <div class="thread-head">
          <h2 id="thread-title">{T.team}</h2>
          <p class="muted small">{team ? T.teamHint : T.teamFirst}</p>
        </div>
        <Thread key={drawn} messages={team ? team.messages : []} item={m => <TeamMessage key={m.id} message={m} />} />
        <MessageComposer key={opened} files={false} send={write} />
      </section>
    );
  if (pane.kind === 'inbox')
    return (
      <section id="thread">
        <Back />
        <div class="thread-head">
          <h2 id="thread-title">{pane.c.email || T.noEmail}</h2>
          <p class="muted small">{T.inboxHint}</p>
        </div>
        <Thread key={drawn} messages={pane.c.messages} item={m => <InboxMessage key={m.id} message={m} />} />
        <MessageComposer key={opened} files={false} send={write} />
      </section>
    );
  const { c } = pane;
  return (
    <section id="thread">
      <Back />
      <div class="thread-head">
        <h2 id="thread-title">{pane.title}</h2>
        <p class="muted small">
          {String(T.with).replace('{who}', pane.other)}
          {pane.booking && (
            <>
              {' · '}
              <a href={pane.booking}>{T.seeBooking}</a>
            </>
          )}
        </p>
      </div>
      <Thread
        key={drawn}
        messages={c.messages}
        item={m => (
          <ConversationMessage key={m.id} message={m} mine={Boolean(me && m.senderId === me.id)} other={pane.other} />
        )}
      />
      <MessageComposer key={opened} send={write} />
    </section>
  );
}
