import { useEffect, useState } from 'preact/hooks';

import { fill, S, words } from '@web/lib/akoste';

/** The unread messages, which have their own inbox, on one line that opens them (GET /conversations/unread); none, no line. */
export function UnreadMessagesLine({ auth }: { auth: string }) {
  const [total, setTotal] = useState(0);
  useEffect(() => {
    S()
      .call<{ total?: number }>('/conversations/unread', { auth })
      .then(({ status, data }) => setTotal(status === 200 && data ? data.total || 0 : 0))
      .catch(() => setTotal(0));
  }, [auth]);
  const T = words();
  return (
    <a class="notice-messages" id="messages-line" href="../messages/" data-nav-keep hidden={!total}>
      {total > 0 && (
        <>
          <span>{total === 1 ? T.messages.one : fill(T.messages.many, { n: total })}</span>
          <span class="notice-open">{T.openMessages} →</span>
        </>
      )}
    </a>
  );
}
