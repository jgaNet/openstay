import { useEffect } from 'preact/hooks';

import { AskBlank } from '@web/components/atoms/ask/AskBlank';
import { AskExtra } from '@web/components/atoms/ask/AskExtra';
import { keepCriteria, understood, type AskWords, type Blank, type Extra, type Said } from '@web/lib/ask';
import { useAsk } from '@web/stores/ask';

/** The request as a sentence with blanks, each said in the page's words by understand.js; the criteria kept for this tab. */
export function AskSentence({ words }: { words: AskWords }) {
  const q = useAsk(s => s.q);
  const opened = useAsk(s => s.opened);
  const b = understood().blanks(q, words.lang) as Record<Blank, Said> & { extras: Extra[] };
  useEffect(() => keepCriteria(q), [q]);
  const blank = (name: Blank) => (
    <AskBlank
      name={name}
      said={b[name]}
      label={words.lang === 'fr' ? `${words.names[name]} : ${b[name].text}` : `${words.names[name]}: ${b[name].text}`}
      expanded={opened === name}
      onClick={() => {
        const ask = useAsk.getState();
        if (ask.opened === name) ask.closeEditor(true);
        else ask.openEditor(name);
      }}
    />
  );
  const remove = (x: Extra) => {
    const { q: now, set, focusOn } = useAsk.getState();
    if (x.field === 'pets') set({ ...now, pets: false });
    else set({ ...now, settings: now.settings.filter(s => `setting:${s}` !== x.field) });
    focusOn('#ask-sentence [data-blank="budget"]');
  };
  return (
    <p class="ask-sentence" id="ask-sentence" aria-label={words.sentence} aria-live="polite">
      {`${words.lead} `}
      {blank('kind')} {blank('place')} {blank('dates')}
      {` ${words.forW} `}
      {blank('guests')}
      {', '}
      {blank('budget')}
      {b.extras.map(x => [
        ', ',
        <AskExtra
          key={x.field}
          text={x.text}
          removeLabel={words.remove.replace('{t}', x.text)}
          onRemove={() => remove(x)}
        />,
      ])}
      {'.'}
    </p>
  );
}
