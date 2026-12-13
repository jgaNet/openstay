/**
 * A language tag, as a text written on Port Ouvert is labelled with it (a listing's, a room type's, an establishment's): a language of two
 * or three letters, optionally a dash and a two-letter region (`fr`, `en-GB`), and the rule that chooses, among the languages a text is
 * written in, the one a reader is given (request 85). Every context that keeps texts in several languages chooses with it (ADR 126).
 */
const TAG = /^([A-Za-z]{2,3})(?:-([A-Za-z]{2}))?$/;

/** The tag in the form a text keeps it, or `null` when the text is not a language tag. Case does not matter in what is given. */
export function normaliseLanguageTag(raw: unknown): string | null {
  const match = typeof raw === 'string' ? TAG.exec(raw) : null;
  if (!match) return null;
  const [, language, region] = match;
  return region ? `${language.toLowerCase()}-${region.toUpperCase()}` : language.toLowerCase();
}

/** A tag of the header's ranked list: the languages a reader takes, by their `q` weight, highest first and then in the order written. */
function rankedTags(acceptLanguage: string | null | undefined): string[] {
  if (!acceptLanguage) return [];
  const entries: { tag: string; weight: number; order: number }[] = [];
  acceptLanguage.split(',').forEach((item, order) => {
    const [rawTag, ...params] = item.split(';').map(part => part.trim());
    // `*` names no language: it is the default, which is where the choice ends anyway.
    if (rawTag === '*') return;
    const tag = normaliseLanguageTag(rawTag);
    if (!tag) return;
    let weight = 1;
    for (const param of params) {
      const match = /^q=(.*)$/i.exec(param);
      if (match) weight = Number(match[1]);
    }
    if (!Number.isFinite(weight) || weight <= 0) return;
    entries.push({ tag, weight, order });
  });
  return entries.sort((a, b) => b.weight - a.weight || a.order - b.order).map(entry => entry.tag);
}

/**
 * The language a reader is given: the best match for their `Accept-Language` among the languages a text is written in.
 * The header's languages are taken by their weight, highest first, then in the order written; for each in turn, a text in
 * exactly that tag, else a text in its language alone (`fr` for `fr-CH`), else a text in the same language with another
 * region, the first in alphabetical order of tags. `*`, no language of the header matched, or no header: the default
 * language, which the text always has.
 */
export function chooseLanguage(
  acceptLanguage: string | null | undefined,
  available: readonly string[],
  defaultTag: string,
): string {
  for (const wanted of rankedTags(acceptLanguage)) {
    if (available.includes(wanted)) return wanted;
    const primary = wanted.split('-')[0];
    if (available.includes(primary)) return primary;
    const sameLanguage = available
      .filter(tag => tag.split('-')[0] === primary)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[0];
    if (sameLanguage !== undefined) return sameLanguage;
  }
  return defaultTag;
}
