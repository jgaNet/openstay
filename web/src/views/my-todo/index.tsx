import { useEffect } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { TodoItem, type Todo } from '@web/components/molecules/TodoItem';

/**
 * What is due, an MCP Apps view (ADR 135, ADR 171, ADR 232): the items show_my_todo answers for a signed-in person, as a traveller
 * and as a host, in the order the server gave them, the most urgent first. Presentation only: it sorts nothing, reads no clock and
 * decides nothing. Each item's gesture is the person's request sent in the conversation (ui/message), so that the model reads what it
 * needs and asks for their approval on Akoste's page when the step engages them (ADR 100).
 */
interface Words extends ViewTexts {
  title: string;
  today: (day: string) => string;
  none: string;
  traveller: string;
  host: string;
  due: (day: string) => string;
  kinds: Record<string, string>;
  ask: Record<string, (title: string) => string>;
  go: string;
  asked: string;
  notAsked: string;
}

interface Answer {
  today?: string;
  items: Todo[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Ce qui vous attend…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'À jour.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette demande',
    failed: 'La liste n’a pas pu être lue.',
    cancelled: 'La demande a été annulée.',
    colon: ' : ',
    title: 'À faire',
    today: day => `Au ${day}`,
    none: 'Rien ne vous attend : tout est en ordre.',
    traveller: 'En voyage',
    host: 'Côté hôte',
    due: day => `avant le ${day.slice(0, 10)}`,
    kinds: {
      pay: 'Paiement à faire',
      arrival: 'Arrivée proche',
      stay: 'Séjour en cours',
      'review-stay': 'Avis sur le séjour',
      waiting: 'En attente de l’hôte',
      'answer-request': 'Demande à traiter',
      'arrival-instructions': 'Instructions d’arrivée',
      'review-guest': 'Avis sur le voyageur',
      'complete-listing': 'Annonce à terminer',
      messages: 'Messages non lus',
    },
    ask: {
      pay: title => `Je veux payer ma réservation « ${title} ».`,
      arrival: title => `Comment j’arrive à « ${title} » ?`,
      stay: title => `Mon séjour à « ${title} » : que dois-je faire ?`,
      'review-stay': title => `Je veux laisser un avis sur mon séjour à « ${title} ».`,
      waiting: title => `Où en est ma demande pour « ${title} » ?`,
      'answer-request': title => `Montre-moi la demande pour « ${title} » et le passeport du voyageur.`,
      'arrival-instructions': title => `Aide-moi à écrire les instructions d’arrivée de « ${title} ».`,
      'review-guest': title => `Je veux laisser un avis sur le voyageur de « ${title} ».`,
      'complete-listing': title => `Aide-moi à terminer l’annonce « ${title} ».`,
      messages: title => `Lis-moi les messages non lus de « ${title} » et propose une réponse.`,
    },
    go: 'Demander à l’assistant',
    asked: 'Demande envoyée.',
    notAsked: 'La demande n’a pas pu être envoyée dans la conversation.',
  },
  en: {
    loading: 'What is due…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Up to date.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this request',
    failed: 'The list could not be read.',
    cancelled: 'The request was cancelled.',
    colon: ': ',
    title: 'To do',
    today: day => `As of ${day}`,
    none: 'Nothing is due: everything is in order.',
    traveller: 'Travelling',
    host: 'Hosting',
    due: day => `by ${day.slice(0, 10)}`,
    kinds: {
      pay: 'Payment due',
      arrival: 'Arrival soon',
      stay: 'Stay under way',
      'review-stay': 'Review the stay',
      waiting: 'Waiting for the host',
      'answer-request': 'Request to answer',
      'arrival-instructions': 'Arrival instructions',
      'review-guest': 'Review the guest',
      'complete-listing': 'Listing to complete',
      messages: 'Unread messages',
    },
    ask: {
      pay: title => `I want to pay my booking “${title}”.`,
      arrival: title => `How do I get into “${title}”?`,
      stay: title => `My stay at “${title}”: what should I do?`,
      'review-stay': title => `I want to review my stay at “${title}”.`,
      waiting: title => `Where does my request for “${title}” stand?`,
      'answer-request': title => `Show me the request for “${title}” and the traveller’s passport.`,
      'arrival-instructions': title => `Help me write the arrival instructions of “${title}”.`,
      'review-guest': title => `I want to review the guest of “${title}”.`,
      'complete-listing': title => `Help me complete the listing “${title}”.`,
      messages: title => `Read me the unread messages of “${title}” and propose a reply.`,
    },
    go: 'Ask the assistant',
    asked: 'Request sent.',
    notAsked: 'The request could not be sent in the conversation.',
  },
};

const URGENT = ['pay', 'answer-request'];

function MyTodo({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const items = Array.isArray(answer.items) ? answer.items : [];
  const ask = async (item: Todo) => {
    const words = t.ask[item.kind];
    kit.status((await kit.message(words ? words(item.title) : (item.detail ?? ''))) ? t.asked : t.notAsked);
  };
  const list = (role: Todo['role'], heading: string) => {
    const mine = items.filter(item => item.role === role);
    if (!mine.length) return null;
    return (
      <>
        <h2>{heading}</h2>
        <ol class="items" aria-label={heading}>
          {mine.map(item => (
            <TodoItem
              item={item}
              kindLabel={t.kinds[item.kind] || item.kind}
              due={item.dueBy ? t.due(item.dueBy) : null}
              urgent={URGENT.includes(item.kind)}
            >
              <button type="button" onClick={() => void ask(item)}>
                {t.go}
              </button>
            </TodoItem>
          ))}
        </ol>
      </>
    );
  };
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, [answer]);
  return (
    <>
      <h1>{t.title}</h1>
      {answer.today ? <p class="muted">{t.today(answer.today)}</p> : null}
      {items.length ? null : (
        <p class="notice" role="status">
          {t.none}
        </p>
      )}
      {list('traveller', t.traveller)}
      {list('host', t.host)}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-my-todo',
  tool: 'show_my_todo',
  texts: TEXTS,
  argsOf: () => ({}),
  isAnswer: answer => answer && Array.isArray(answer.items),
  View: MyTodo,
});
