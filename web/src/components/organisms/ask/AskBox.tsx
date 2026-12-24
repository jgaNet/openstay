import { useEffect, useLayoutEffect } from 'preact/hooks';

import { AskDestinationMenu } from '@web/components/molecules/ask/AskDestinationMenu';
import { AskSentence } from '@web/components/molecules/ask/AskSentence';
import { assistantUrl, placesOf, suggested, today, understood, type AskMenuCopy, type AskWords } from '@web/lib/ask';
import { useAsk } from '@web/stores/ask';

import { AskEditor } from './AskEditor';

/**
 * The home page's request, drawn in its form (`#ask`): the sentence with blanks, the places a blank suggests, where the request
 * goes, and the editor. The form sends it: "Sur Akoste" opens the search page with the criteria — a search needs a place, so
 * it asks where first — and ChatGPT or Claude receive the sentence the blanks say. The examples under the form and the kinds
 * of stay below the hero, which the site writes without a script, fill the sentence when clicked.
 */
export function AskBox({ words, menu }: { words: AskWords; menu: AskMenuCopy }) {
  const focus = useAsk(s => s.focus);

  useLayoutEffect(() => {
    if (focus) document.querySelector<HTMLElement>(focus.on)?.focus();
  }, [focus?.n]);

  useEffect(() => {
    const form = document.getElementById('ask') as HTMLFormElement | null;
    if (!form) return;
    const U = understood();
    const submit = (e: Event) => {
      e.preventDefault();
      const { q, destination, openEditor } = useAsk.getState();
      if (destination !== 'akoste')
        return void window.open(assistantUrl(destination, U.sentence(q, words.lang), menu), '_blank', 'noopener');
      // Where is the one blank a search cannot do without being asked.
      if (!q.city && !q.region) return void openEditor('place');
      const keep = window.Akoste && window.Akoste.keep ? window.Akoste.keep.slice(1) + '&' : '';
      location.href = `search/?${keep}${U.searchQuery(q, { today })}`;
    };
    // A suggestion fills every blank, as if the person had said it; it goes to an assistant straight away, and to Akoste's
    // search once the person has read it and pressed Demander.
    const chip = (c: HTMLElement) => () => {
      const ask = useAsk.getState();
      ask.set(suggested(c.dataset.ask || c.textContent || '', words.lang));
      ask.closeEditor(false);
      if (ask.destination !== 'akoste') return void form.requestSubmit();
      ask.focusOn('#ask-go');
    };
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
      const ask = useAsk.getState();
      if (ask.menu && !target.closest('.ask-send')) ask.openMenu(false);
      if (ask.opened && !target.closest('#ask-edit, .blank, .ask-send, .hp-way')) ask.closeEditor(false);
    };
    const bound: [Element, string, EventListener][] = [
      [form, 'submit', submit],
      ...[...document.querySelectorAll<HTMLElement>('.chip')].map(c => [c, 'click', chip(c)] as [Element, string, EventListener]), // prettier-ignore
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
