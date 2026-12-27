import { useEffect } from 'preact/hooks';

import { AskBlank } from '@web/components/atoms/ask/AskBlank';
import { CLAUSES, clauses, keepCriteria, said, type AskWords, type Blank, type Said } from '@web/lib/ask';
import { useAsk } from '@web/stores/ask';

/**
 * The request as a sentence with blanks, each said in the page's words by understand.js (and, on the search page, what its search
 * asks beyond them), then the clauses every filter is said by, each once it is set (« noté 4,5 et plus », « avec Wi-Fi et
 * parking »); after the sentence, « + préciser » adds one not said yet. The criteria are kept for this tab.
 */
export function AskSentence({ words }: { words: AskWords }) {
  const q = useAsk(s => s.q);
  const opened = useAsk(s => s.opened);
  const b = said(q, words);
  const c = clauses(q, words);
  useEffect(() => keepCriteria(q), [q]);
  const blank = (name: Blank, it: Said) => (
    <AskBlank
      name={name}
      said={it}
      label={words.lang === 'fr' ? `${words.names[name]} : ${it.text}` : `${words.names[name]}: ${it.text}`}
      expanded={opened === name}
      onClick={() => {
        const ask = useAsk.getState();
        if (ask.opened === name) ask.closeEditor(true);
        else ask.openEditor(name);
      }}
    />
  );
  return (
    <div class="ask-line">
      <p class="ask-sentence" id="ask-sentence" aria-label={words.sentence} aria-live="polite">
        {`${words.lead} `}
        {blank('kind', b.kind)} {blank('place', b.place)} {blank('dates', b.dates)}
        {` ${words.forW} `}
        {blank('guests', b.guests)}
        {', '}
        {/* The budget, then each clause once set (or while its editor, opened from « + préciser », asks it), each kept with the
            comma or the full stop after it, so that a line never starts with one. */}
        {[
          blank('budget', b.budget),
          ...CLAUSES.filter(k => c[k] || opened === k).map(k =>
            blank(k, c[k] || { text: words.names[k].toLowerCase(), empty: true }),
          ),
        ].map((it, i, all) => [
          i ? ' ' : '',
          <span key={i} class="clause">
            {it}
            {i < all.length - 1 ? ',' : '.'}
          </span>,
        ])}
      </p>{' '}
      <AskBlank
        name="more"
        said={{ text: words.clauses.more, empty: true }}
        label={words.names.more}
        expanded={opened === 'more'}
        onClick={() => {
          const ask = useAsk.getState();
          if (ask.opened === 'more') ask.closeEditor(true);
          else ask.openEditor('more');
        }}
      />
    </div>
  );
}
