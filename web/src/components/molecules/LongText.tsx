import { useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';

const LONG = 140;

/**
 * A long text (a note, a summary): its first three lines (`.clamp`), and a button that opens the rest and closes it again, as the
 * site's pages draw it; a short one whole, without a button.
 */
export function LongText({
  tag: Tag = 'div',
  class: className = '',
  text,
}: {
  tag?: 'div' | 'p';
  class?: string;
  text: string;
}) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONG) return <Tag class={className || undefined}>{text}</Tag>;
  const T = words();
  return (
    <>
      <Tag class={[className, open ? '' : 'clamp'].filter(Boolean).join(' ')}>{text}</Tag>
      <button
        type="button"
        class="link-btn more"
        data-more
        aria-expanded={open ? 'true' : 'false'}
        onClick={() => setOpen(!open)}
      >
        {open ? T.less : T.more}
      </button>
    </>
  );
}
