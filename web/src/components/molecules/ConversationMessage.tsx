import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { download, report, type Message } from '@web/stores/messages';

function size(bytes: number) {
  const [b, kb, mb] = words().units as string[];
  if (bytes < 1024) return `${bytes} ${b}`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} ${kb}`;
  return `${(bytes / 1048576).toFixed(1)} ${mb}`;
}

/** Why a message is reported, sent with it (POST /messages/{id}/report), or let go. */
function ReportForm({ messageId, close }: { messageId: string; close: (sent: boolean) => void }) {
  const T = words();
  const hide = useAlert(state => state.hide);
  const [busy, run] = useBusy();
  const why = useRef<HTMLTextAreaElement>(null);
  useEffect(() => why.current?.focus(), []);
  return (
    <form
      class="report-form"
      onSubmit={e => {
        e.preventDefault();
        void run(async () => {
          hide();
          if (await report(messageId, why.current?.value.trim() ?? '')) close(true);
        });
      }}
    >
      <label for={`r-${messageId}`}>{T.reportWhy}</label>
      <textarea id={`r-${messageId}`} rows={2} maxLength={500} ref={why} />
      <div class="actions">
        <Button class="small-btn" type="submit" busy={busy}>
          {T.reportSend}
        </Button>
        <button class="linkbtn" type="button" onClick={() => close(false)}>
          {T.cancel}
        </button>
      </div>
    </form>
  );
}

/** A message of a conversation between a traveller and a host: its text, its files, what was masked; theirs, reported. */
export function ConversationMessage({ message: m, mine, other }: { message: Message; mine: boolean; other: string }) {
  const T = words();
  const [reporting, setReporting] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const files = m.attachments || [];
  return (
    <li class={'msg ' + (mine ? 'mine' : 'theirs')}>
      <div class="bubble">
        <span class="sr-only">{mine ? T.you : other} :</span>
        <p class="msg-text">{m.text}</p>
        {files.length > 0 && (
          <ul class="files">
            {files.map(a => (
              <li key={a.id}>
                <button
                  type="button"
                  class="linkbtn file"
                  data-file={a.id}
                  data-name={a.name}
                  onClick={() => void download(a)}
                >
                  {a.name}
                </button>{' '}
                <span class="muted small">{size(a.size)}</span>
              </li>
            ))}
          </ul>
        )}
        {m.masked && <p class="masked small">{T.masked}</p>}
      </div>
      <div class="msg-meta small muted">
        <time dateTime={m.sentAt}>{S().when(m.sentAt, T.locale)}</time>
        {!mine && (
          <>
            {' · '}
            <button
              type="button"
              class="linkbtn report"
              data-report={m.id}
              ref={button}
              onClick={() => (reporting ? document.getElementById(`r-${m.id}`)?.focus() : setReporting(true))}
            >
              {T.report}
            </button>
          </>
        )}
      </div>
      {reporting && (
        <ReportForm
          messageId={m.id}
          close={sent => {
            setReporting(false);
            if (!sent) button.current?.focus();
          }}
        />
      )}
    </li>
  );
}

/** A message of a conversation with the Akoste team, as the account reads it (ADR 133). */
export function TeamMessage({ message: m }: { message: Message }) {
  const T = words();
  return (
    <li class={'msg ' + (m.fromTeam ? 'theirs team' : 'mine')}>
      <div class="bubble">
        <span class="sr-only">{m.fromTeam ? T.team : T.you} :</span>
        <p class="msg-text">{m.text}</p>
      </div>
      <div class="msg-meta small muted">
        {m.fromTeam ? `${T.team} · ` : ''}
        <time dateTime={m.sentAt}>{S().when(m.sentAt, T.locale)}</time>
      </div>
    </li>
  );
}

/** A message of an account's conversation with the team, as an administrator reads it (ADR 153). */
export function InboxMessage({ message: m }: { message: Message }) {
  const T = words();
  const who = m.fromTeam ? T.team : T.account;
  return (
    <li class={'msg ' + (m.fromTeam ? 'mine' : 'theirs')}>
      <div class="bubble">
        <span class="sr-only">{who + ' :'}</span>
        <p class="msg-text">{m.text}</p>
      </div>
      <div class="msg-meta small muted">
        <span class="who">{who}</span> · <time dateTime={m.sentAt}>{S().when(m.sentAt, T.locale)}</time>
      </div>
    </li>
  );
}
