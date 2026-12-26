import { useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/**
 * The composer of a conversation (the site's former messages.js): the text, the files (PDF, JPEG or PNG) where the conversation takes them,
 * Ctrl + Enter to send. A text left empty is not sent; what is sent is emptied once it is.
 */
export function MessageComposer({
  files = true,
  send,
}: {
  files?: boolean;
  send: (text: string, files: File[]) => Promise<boolean>;
}) {
  const T = words();
  const said = files ? T.hint : T.hintText;
  const [hint, setHint] = useState<string>(said);
  const { show, hide } = useAlert();
  const [busy, run] = useBusy();
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      class="composer"
      id="composer"
      novalidate
      ref={form}
      onSubmit={e => {
        e.preventDefault();
        const text = area.current?.value.trim() ?? '';
        if (!text) return void (show('error', T.errors?.InvalidMessageText), area.current?.focus());
        void run(async () => {
          hide();
          const ok = await send(text, Array.from(input.current?.files || []));
          if (ok) {
            if (area.current) area.current.value = '';
            if (input.current) input.current.value = '';
            setHint(said);
            area.current?.focus();
          }
        });
      }}
    >
      <label class="sr-only" for="composer-text">
        {T.write}
      </label>
      <textarea
        id="composer-text"
        rows={2}
        maxLength={2000}
        placeholder={T.write}
        required
        ref={area}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.current?.requestSubmit();
        }}
      />
      {files && (
        <label class="attach">
          <input
            type="file"
            id="composer-files"
            accept="application/pdf,image/jpeg,image/png"
            multiple
            aria-describedby="composer-hint"
            ref={input}
            onChange={() => {
              const names = Array.from(input.current?.files || []).map(f => f.name);
              setHint(names.length ? String(T.attached).replace('{files}', names.join(', ')) : said);
            }}
          />
          <span aria-hidden="true">📎</span>
          <span>{T.attach}</span>
        </label>
      )}
      <Button class="pill-btn primary" type="submit" busy={busy}>
        {T.send}
      </Button>
      <p class="muted small composer-hint" id="composer-hint">
        {hint}
      </p>
    </form>
  );
}
