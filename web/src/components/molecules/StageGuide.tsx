import { Fragment } from 'preact';

import { lang } from '@web/lib/akoste';
import { IconSvg } from '@web/components/atoms/IconSvg';

/** An open book. */
const BOOK_ICON = 'M2 4.5h6a4 4 0 0 1 4 4V20a3 3 0 0 0-3-3H2zM22 4.5h-6a4 4 0 0 0-4 4V20a3 3 0 0 1 3-3h7z';

/** A chevron pointing down; turned up once the guide is open. */
const CHEVRON = 'M6 9l6 6 6-6';

const COPY = {
  fr: { of: 'Guide de {place}' },
  en: { of: 'Guide to {place}' },
};

/**
 * What is worth knowing at a stage, as a member or their assistant wrote it (its `guide`): folded under its title so that the page
 * stays short, unfolded to read. Plain text: a blank line starts a paragraph, a line that starts with « - » or « • » is an item.
 * Nothing when the stage has no guide.
 */
export function StageGuide({ place, guide, open = false }: { place: string; guide?: string | null; open?: boolean }) {
  if (!guide) return null;
  const T = COPY[lang()];
  const blocks = guide.split(/\n\s*\n/).map(block => block.split('\n').filter(line => line.trim()));
  return (
    <details class="stage-guide" data-guide open={open}>
      <summary>
        <span class="stage-guide-icon" aria-hidden="true">
          <IconSvg path={BOOK_ICON} />
        </span>
        <span>{T.of.replace('{place}', place)}</span>
        <span class="stage-guide-chevron" aria-hidden="true">
          <IconSvg path={CHEVRON} />
        </span>
      </summary>
      <div class="stage-guide-body">
        {blocks.map((lines, i) =>
          lines.every(line => /^\s*[-•]\s+/.test(line)) ? (
            <ul key={i}>
              {lines.map((line, j) => (
                <li key={j}>{line.replace(/^\s*[-•]\s+/, '')}</li>
              ))}
            </ul>
          ) : (
            <p key={i}>
              {lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {line}
                </Fragment>
              ))}
            </p>
          ),
        )}
      </div>
    </details>
  );
}
