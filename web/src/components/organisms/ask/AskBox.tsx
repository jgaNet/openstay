import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

import { AskDestinationMenu } from '@web/components/molecules/ask/AskDestinationMenu';
import { AskSentence } from '@web/components/molecules/ask/AskSentence';
import {
  assistantUrl,
  placesOf,
  sentence,
  suggested,
  today,
  understood,
  type AskMenuCopy,
  type AskWords,
  type Criteria,
} from '@web/lib/ask';
import { filterParams } from '@web/lib/askSearch';
import { useAsk } from '@web/stores/ask';

import { AskEditor } from './AskEditor';

/**
 * An example of a request fills every blank, as if the person had said it; it goes to an assistant straight away, and to Akoste's
 * search once the person has read it and pressed Demander.
 */
export function askExample(text: string, words: AskWords): void {
  const ask = useAsk.getState();
  ask.set(suggested(text, words.lang));
  ask.closeEditor(false);
  if (ask.destination !== 'akoste')
    return void (document.getElementById('ask') as HTMLFormElement | null)?.requestSubmit();
  ask.focusOn('#ask-go');
}

/**
 * The request, drawn in its form (`#ask`): the sentence with blanks, the places a blank suggests, where the request goes, and the
 * editor. The form sends it: ChatGPT or Claude receive the sentence the blanks say; "Sur Akoste" is the page's (`onAkoste`: the
 * search page searches in place), and by default (the home page) opens the search page with the criteria — a search needs a
 * place, so it asks where first. On the home page, the examples under the form and the kinds of stay below the hero, which the
 * site writes without a script, fill the sentence when clicked.
 */
export function AskBox({
  words,
  menu,
  onAkoste,
}: {
  words: AskWords;
  menu: AskMenuCopy;
  onAkoste?: (q: Criteria) => void;
}) {
  const focus = useAsk(s => s.focus);
  const akoste = useRef(onAkoste);
  akoste.current = onAkoste;

  useLayoutEffect(() => {
    // A clause taken out is no longer there: the focus goes to « + préciser », which adds one.
    if (focus)
      (document.querySelector<HTMLElement>(focus.on) || document.querySelector<HTMLElement>('.ask-line [data-blank="more"]'))?.focus(); // prettier-ignore
  }, [focus?.n]);

  useEffect(() => {
    const form = document.getElementById('ask') as HTMLFormElement | null;
    if (!form) return;
    const U = understood();
    const submit = (e: Event) => {
      e.preventDefault();
      const { q, destination, openEditor } = useAsk.getState();
      if (destination !== 'akoste')
        return void window.open(assistantUrl(destination, sentence(q, words), menu), '_blank', 'noopener');
      if (akoste.current) return void akoste.current(q);
      // Where is the one blank a search cannot do without being asked.
      if (!q.city && !q.region) return void openEditor('place');
      const keep = window.Akoste && window.Akoste.keep ? window.Akoste.keep.slice(1) + '&' : '';
      const filters = filterParams(q);
      location.href = `search/?${keep}${U.searchQuery(q, { today })}${filters ? `&${filters}` : ''}`;
    };
    const chip = (c: HTMLElement) => () => askExample(c.dataset.ask || c.textContent || '', words);
    // A kind of stay fills the sentence's first blank, then asks where: a search needs a place.
    const way = (a: HTMLElement) => (e: Event) => {
      e.preventDefault();
      const k = a.dataset.kind;
      const ask = useAsk.getState();
      ask.change({ free: k === 'free', kind: k === 'free' ? null : k || null });
      form.scrollIntoView({ block: 'center' });
      const { q } = useAsk.getState();
      ask.openEditor(q.city || q.region ? 'dates' : 'place');
    };
    // A click elsewhere closes the menu, and the editor.
    const outside = (e: MouseEvent) => {
      const target = e.target as Element;
      // A choice that opened another editor (« + préciser ») is gone from the page once drawn again: it was inside.
      if (!target.isConnected) return;
      const ask = useAsk.getState();
      if (ask.menu && !target.closest('.ask-send')) ask.openMenu(false);
      if (ask.opened && !target.closest('#ask-edit, .blank, .ask-send, .hp-way')) ask.closeEditor(false);
      // Opening « Demander » closes the editor, which would lie over its menu.
      else if (ask.opened && target.closest('#ask-go')) ask.closeEditor(false);
    };
    const bound: [Element, string, EventListener][] = [
      [form, 'submit', submit],
      ...[...document.querySelectorAll<HTMLElement>('.chip[data-ask]')].map(c => [c, 'click', chip(c)] as [Element, string, EventListener]), // prettier-ignore
      ...[...document.querySelectorAll<HTMLElement>('.hp-way[data-kind]')].map(a => [a, 'click', way(a)] as [Element, string, EventListener]), // prettier-ignore
    ];
    for (const [el, type, fn] of bound) el.addEventListener(type, fn);
    document.addEventListener('click', outside);
    return () => {
      for (const [el, type, fn] of bound) el.removeEventListener(type, fn);
      document.removeEventListener('click', outside);
    };
  }, []);

  const send = () => (document.getElementById('ask') as HTMLFormElement | null)?.requestSubmit();

  return (
    <>
      <AskSentence words={words} />
      <datalist id="ask-places">
        {placesOf(words.lang).map(p => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <AskDestinationMenu copy={menu} onSend={send} />
      <AskEditor words={words} />
    </>
  );
}
