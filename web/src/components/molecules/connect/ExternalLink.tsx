import type { ComponentChildren, JSX } from 'preact';

type Props = JSX.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  newTab: string;
  children: ComponentChildren;
};

/** A link to another site, in a new tab, that says so to a screen reader and shows it with an arrow. */
export function ExternalLink({ href, newTab, children, ...rest }: Props) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
      <span class="sr-only">{' ' + newTab}</span>
      <span aria-hidden="true" class="ext">
        {' ↗'}
      </span>
    </a>
  );
}
