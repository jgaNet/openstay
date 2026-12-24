import { h, type ComponentChildren } from 'preact';

/** The elements a word of the dictionary may carry (a link to another page, a word in bold); anything else is drawn as its text. */
const ELEMENTS = new Set(['a', 'b', 'strong', 'em', 'i', 'code', 'br', 'span']);
/** A link of the dictionary: to a page of the site (relative, from the root, a fragment) or at http(s). */
const LINK = /^(https?:|\.{0,2}\/|#)/i;

function nodes(node: Node, key: number): ComponentChildren {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  const children = [...element.childNodes].map(nodes);
  if (!ELEMENTS.has(tag)) return children;
  const props: Record<string, string | number> = { key };
  const className = element.getAttribute('class');
  if (className) props.class = className;
  if (tag === 'a') {
    const href = element.getAttribute('href') ?? '';
    if (LINK.test(href)) props.href = href;
    for (const name of ['target', 'rel', 'hreflang', 'lang'])
      if (element.hasAttribute(name)) props[name] = element.getAttribute(name) ?? '';
  }
  return h(tag, props, children);
}

/**
 * A word of the page's dictionary that carries markup (`… <a href="../login/">Se connecter ?</a>`), drawn as elements: read by the
 * browser's parser into a document of its own, never written as HTML into the page; only links and emphasis are kept.
 */
export function MarkupText({ text }: { text: string }) {
  if (!/[<&]/.test(text)) return <>{text}</>;
  const body = new DOMParser().parseFromString(`<!doctype html><body>${text}`, 'text/html').body;
  return <>{[...body.childNodes].map(nodes)}</>;
}
