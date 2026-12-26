import { useEffect } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { ConversationList } from '@web/components/organisms/ConversationList';
import { ConversationPane } from '@web/components/organisms/ConversationPane';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { route, startPolling, stopPolling, toLogin, useMessages } from '@web/stores/messages';

const COPY = {
  fr: {
    title: 'Mes messages',
    lede: "Vos conversations avec les hôtes et les voyageurs. Les coordonnées restent masquées tant que le séjour n'est pas payé.",
  },
  en: {
    title: 'My messages',
    lede: 'Your conversations with hosts and travellers. Contact details stay hidden until the stay is paid.',
  },
};

/**
 * Messages (the site's former messages.js): the account's conversations (GET /conversations/mine), latest first, and one at #<id>, marked read
 * as it is opened; the conversation with the Akoste team (ADR 133); for an administrator, the team's inbox (ADR 153).
 */
export default function MessagesPage() {
  const copy = COPY[lang()];
  const thread = useMessages(state => state.pane.kind !== 'empty');
  useEffect(() => {
    if (!S().api) return useAlert.getState().show('notice', words().prelaunch);
    if (!S().token.get()) return void toLogin();
    const hashchange = () => void route();
    const visibility = () => {
      if (document.hidden) stopPolling();
      else if (useMessages.getState().openId) startPolling();
    };
    window.addEventListener('hashchange', hashchange);
    document.addEventListener('visibilitychange', visibility);
    void route();
    return () => {
      window.removeEventListener('hashchange', hashchange);
      document.removeEventListener('visibilitychange', visibility);
      stopPolling();
    };
  }, []);
  const started = Boolean(S().api && S().token.get());
  return (
    <div class="messages-col">
      <header>
        <h1>{copy.title}</h1>
        <p class="lede muted">{copy.lede}</p>
      </header>
      <Alert />
      <div class={'messages' + (started && thread ? ' has-thread' : '')} id="messages">
        <section id="list" aria-label="Conversations">
          <ConversationList />
        </section>
        {started ? <ConversationPane /> : <section id="thread" />}
      </div>
    </div>
  );
}
