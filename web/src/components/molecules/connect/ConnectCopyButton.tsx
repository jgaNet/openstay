import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { announce, type ConnectWords } from '@web/lib/connect';
import { copyText } from '@web/lib/clipboard';

type Props = {
  T: ConnectWords;
  text: string;
  label: string;
  onCopied(): void;
  /** The text shown, selected for the person to copy by hand when the clipboard refuses. */
  select?: RefObject<HTMLElement>;
};

/** A copy button of the /connect page: « Copied » for a moment and said to a screen reader, or the text selected when it fails. */
export function ConnectCopyButton({ T, text, label, onCopied, select }: Props) {
  const [state, setState] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      class="btn copy"
      aria-label={label}
      data-state={state ?? undefined}
      onClick={async () => {
        const ok = await copyText(text);
        clearTimeout(timer.current);
        if (ok) {
          setState('copied');
          announce(T.copiedAnnounce);
          onCopied();
        } else {
          setState('failed');
          announce(T.copyFailed);
          if (select?.current) {
            const range = document.createRange();
            range.selectNodeContents(select.current);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
          }
        }
        timer.current = setTimeout(() => setState(null), 2500);
      }}
    >
      <span>{state === 'copied' ? T.copied : T.copy}</span>
    </button>
  );
}
