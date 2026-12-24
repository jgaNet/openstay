import type { ComponentChildren } from 'preact';

/**
 * A short status word in a badge (`.badge`, the assistant's views' stylesheet), its kind as its `data-status` (draft, published,
 * cancelled…); any other `data-*` given (the payment's status, the booking mode) is written beside it.
 */
export function Badge({
  status,
  children,
  ...data
}: {
  status: string;
  children: ComponentChildren;
  [attribute: `data-${string}`]: string | undefined;
}) {
  return (
    <span class="badge" data-status={status} {...data}>
      {children}
    </span>
  );
}
