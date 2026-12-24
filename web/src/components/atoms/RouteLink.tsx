import type { JSX } from 'preact';

type Props = JSX.HTMLAttributes<HTMLAnchorElement> & { href: string; text: string };

/** A route on a map (Google Maps' directions), opened in a new tab (`.trip-route`). */
export function RouteLink({ href, text, ...rest }: Props) {
  return (
    <a class="link-btn trip-route" href={href} rel="noopener noreferrer" target="_blank" {...rest}>
      {text}
    </a>
  );
}
