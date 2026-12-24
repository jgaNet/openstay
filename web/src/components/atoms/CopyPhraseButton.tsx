import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';

import { copyText } from '@web/lib/clipboard';
import { useCopied } from '@web/stores/copied';

type Props = { copy: string; label: string; class: string; id?: string; done?: string; announce: string };

/**
 * A button that puts its text on the clipboard in one click (the site's `button[data-copy]`): it says so for a moment — the class
 * `ok`, and its `data-done` words in place of its own — and the page's live region says « <announce><text> ».
 */
export function CopyPhraseButton({ copy, label, class: className, id, done, announce }: Props) {
  const say = useCopied(state => state.say);
  const [ok, setOk] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      class={ok ? `${className} ok` : className}
      id={id}
      type="button"
      data-copy={copy}
      data-done={done}
      onClick={async () => {
        if (!(await copyText(copy))) return;
        say(announce + copy);
        setOk(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setOk(false), 1500);
      }}
    >
      {ok && done ? done : label}
    </button>
  );
}

/** The page's live region for what was copied (`p.sr-only[role=status]`), at the end of the document as the site had it. */
export function CopiedAnnouncer() {
  const said = useCopied(state => state.said);
  return createPortal(
    <p class="sr-only" role="status" aria-live="polite">
      {said}
    </p>,
    document.body,
  );
}
