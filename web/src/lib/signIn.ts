import { S } from '@web/lib/akoste';

/**
 * After signing in, back to the page that asked for it (`?next=`, a page of this site, read as the browser reads it: `/\evil`, a
 * tab in `//` or `javascript:` resolve elsewhere and are refused), or to the account.
 */
export function backTo(): string | null {
  const next = S().params.get('next');
  if (!next || !next.startsWith('/')) return null;
  try {
    const url = new URL(next, location.origin);
    return url.origin === location.origin ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

export const toAccount = (): void => {
  location.href = backTo() || '../account/' + S().keep;
};

/** A link of the sign-in pages to another of them, carrying the page's own query on (`S.search`). */
export const carried = (href: string): string => href + String(S().search ?? '');
