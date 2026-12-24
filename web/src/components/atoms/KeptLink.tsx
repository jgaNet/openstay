import type { ComponentChildren } from 'preact';

import { S } from '@web/lib/akoste';

/** A link to another page of the site that carries on what the URL kept (`data-keep`: `?api=` on a local try). */
export function KeptLink({
  href,
  class: className,
  children,
}: {
  href: string;
  class?: string;
  children: ComponentChildren;
}) {
  return (
    <a class={className} href={href + S().keep} data-keep="">
      {children}
    </a>
  );
}
