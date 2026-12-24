import type { Blank, Said } from '@web/lib/ask';

/** A blank of the home page's sentence: what it says, a question while it is empty; a click opens its editor under it. */
export function AskBlank({
  name,
  said,
  label,
  expanded,
  onClick,
}: {
  name: Blank;
  said: Said;
  label: string;
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      class={'blank' + (said.empty ? ' empty' : '') + (said.loose ? ' loose' : '')}
      data-blank={name}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded ? 'true' : 'false'}
      onClick={onClick}
    >
      {said.text}
    </button>
  );
}
