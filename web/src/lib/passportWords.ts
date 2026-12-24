import type { StampWords } from '@web/components/molecules/StampList';
import type { CardWords } from '@web/components/organisms/PassportCardBody';
import { S, words } from '@web/lib/akoste';

/**
 * What the site's passport page gives the passport's components (its card, its stamps), read from the page's dictionary
 * (`window.AKOSTE_UI`) and its client (`window.Akoste`): the components read neither, so that the assistant's views draw them too
 * with words of their own (ADR 232).
 */
export function siteCardWords(): CardWords {
  const T = words();
  return {
    noName: T.noName,
    photoAlt: T.photoAlt,
    visaEmail: T.visaEmail,
    visaTwoFactor: T.visaTwoFactor,
    visaMissing: T.visaMissing,
    speaks: T.speaks,
    since: month => String(T.since).replace('{month}', month),
    reviews: count => String(T.reviews).replace('{count}', String(count)),
    noReviews: T.noReviews,
  };
}

/** The site's stamps: their words, and the welcome stamp's day as the site writes a date. */
export function siteStamps(): { words: StampWords; day: (iso: string) => string } {
  const T = words();
  const figures = S().figures as (iso: string, locale: string) => string;
  return {
    words: { label: T.stampsTitle, welcome: T.welcome, appreciations: T.appreciations },
    day: iso => figures(iso, T.locale),
  };
}
