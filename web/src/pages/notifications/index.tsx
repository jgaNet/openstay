import { NoticeList } from '@web/components/organisms/NoticeList';
import { UnreadMessagesLine } from '@web/components/organisms/UnreadMessagesLine';
import { AccountColumn } from '@web/components/templates/AccountColumn';
import { useSignedIn } from '@web/hooks/useSignedIn';
import { lang } from '@web/lib/akoste';

const COPY = {
  fr: { title: 'Notifications', lede: 'Ce qui s’est passé sur vos séjours, vos logements et votre compte.' },
  en: { title: 'Notifications', lede: 'What happened to your stays, your places and your account.' },
};

/** My notifications (the site's former notifications.js): the unread messages on one line, then what happened, newest first. */
export default function NotificationsPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  return (
    <AccountColumn>
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      {auth && <UnreadMessagesLine auth={auth} />}
      {auth ? <NoticeList auth={auth} /> : <ol class="notice-list" id="list-body" aria-live="polite" />}
    </AccountColumn>
  );
}
