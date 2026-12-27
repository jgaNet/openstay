import { useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';

const LONG = 140;

/**
 * A long text (a note, a summary): its first three lines (`.clamp`), and a button that opens the rest and closes it again, as the
 * site's pages draw it; a short one whole, without a button. Soft, it fades out instead, opens when touched, and its button is small.
 */
export function LongText({
  tag: Tag = 'div',
  class: className = '',
  text,
  soft = false,
}: {
  tag?: 'div' | 'p';
  class?: string;
  text: string;
  /** Drawn soft (a visit's note): the text fades out and opens when touched, and its button is a small « Voir plus » with a chevron. */
  soft?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONG) return <Tag class={className || undefined}>{text}</Tag>;
  const T = words();
  return (
    <>
      <Tag
        class={[className, open ? '' : 'clamp', soft ? 'soft-text' : ''].filter(Boolean).join(' ')}
        onClick={soft && !open ? () => setOpen(true) : undefined}
      >
        {text}
      </Tag>
      <button
        type="button"
        class={soft ? 'soft-more' : 'link-btn more'}
        data-more
        aria-expanded={open ? 'true' : 'false'}
        onClick={() => setOpen(!open)}
      >
        {open ? T.less : T.more}
      </button>
    </>
  );
}
