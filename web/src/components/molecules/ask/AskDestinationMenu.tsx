import { useLayoutEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';

import type { AskMenuCopy, Destination } from '@web/lib/ask';
import { useAsk } from '@web/stores/ask';

/**
 * The request's button and where it is sent: the button opens the menu, and a choice sends the request there (`onSend`);
 * Enter and the examples send it where the person asked last. The ChatGPT app's link shows once the document names it.
 */
export function AskDestinationMenu({ copy, onSend }: { copy: AskMenuCopy; onSend: () => void }) {
  const destination = useAsk(s => s.destination);
  const open = useAsk(s => s.menu);
  const menu = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const app = document.querySelector<HTMLMetaElement>('meta[name="akoste-chatgpt-app"]')?.content || '';

  useLayoutEffect(() => {
    if (open) (menu.current?.querySelector<HTMLElement>('[aria-checked="true"]') || menu.current?.querySelector('button'))?.focus(); // prettier-ignore
  }, [open]);

  const pick = (dest: Destination) => {
    const ask = useAsk.getState();
    ask.choose(dest);
    ask.openMenu(false);
    go.current?.focus();
    onSend();
  };
  const keys = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      useAsk.getState().openMenu(false);
      go.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length].focus();
    }
  };

  return (
    <div class="ask-send">
      <button
        ref={go}
        type="button"
        id="ask-go"
        aria-haspopup="menu"
        aria-expanded={open ? 'true' : 'false'}
        aria-controls="ask-menu"
        onClick={() => useAsk.getState().openMenu(!open)}
      >
        <svg aria-hidden="true" style="width:18px;height:18px">
          <use href="#ic-search" />
        </svg>
        <span id="ask-go-label">{copy.go}</span>
        <svg aria-hidden="true" viewBox="0 0 12 12" style="width:12px;height:12px">
          <path
            d="M2.5 4.5 6 8l3.5-3.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <div
        ref={menu}
        class="ask-menu"
        id="ask-menu"
        role="menu"
        aria-label={copy.label}
        hidden={!open}
        onKeyDown={keys}
      >
        {copy.items.map(item => (
          <button
            key={item.dest}
            type="button"
            role="menuitemradio"
            aria-checked={destination === item.dest ? 'true' : 'false'}
            data-dest={item.dest}
            onClick={() => pick(item.dest)}
          >
            {`${item.text} `}
            {item.note ? <small>{item.note}</small> : <span aria-hidden="true">↗</span>}
          </button>
        ))}
        <div class="ask-menu-help">
          <a id="add-chatgpt" href={app || '#'} target="_blank" rel="noopener" hidden={!app}>
            {copy.addChatgpt}
          </a>
          <a href="connect/">{copy.connect}</a>
        </div>
      </div>
    </div>
  );
}
