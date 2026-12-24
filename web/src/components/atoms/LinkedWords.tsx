import type { ComponentChildren } from 'preact';

/**
 * A sentence of the dictionary with blanks (`{name}`), each filled with text or with an element (a link): the sentence is cut
 * at its blanks, never written as markup.
 */
export function LinkedWords({ text, values }: { text: string; values: Record<string, ComponentChildren> }) {
  const parts = String(text).split(/(\{\w+\})/);
  return (
    <>
      {parts.map(part => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        return name && name in values ? values[name] : part;
      })}
    </>
  );
}
