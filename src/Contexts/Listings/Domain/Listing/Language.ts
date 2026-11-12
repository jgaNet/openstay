import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLanguage } from './ListingExceptions';

/** The language a listing's text is written in, by its tag: a language of two or three letters, optionally a dash and a two-letter region. */
export interface LanguageDetails {
  /** The tag as stored: the language in lower case and the region in capitals, as `en`, `fr` or `en-GB`. */
  tag: string;
}

const TAG = /^([A-Za-z]{2,3})(?:-([A-Za-z]{2}))?$/;

/** The tag in the form a listing keeps it, or `null` when the text is not a language tag. Case does not matter in what is given. */
function normaliseTag(raw: unknown): string | null {
  const match = typeof raw === 'string' ? TAG.exec(raw) : null;
  if (!match) return null;
  const [, language, region] = match;
  return region ? `${language.toLowerCase()}-${region.toUpperCase()}` : language.toLowerCase();
}

/**
 * A language a listing is written in: a tag of two or three letters, optionally a dash and a two-letter region (`en`,
 * `fr`, `en-GB`, `pt-BR`). Case does not matter in what is given; the tag is kept with the language in lower case and the
 * region in capitals. Anything else is refused.
 */
export class Language extends ValueObject<LanguageDetails> {
  /** The language every listing is written in until its host makes another the default. */
  static readonly DEFAULT_TAG = 'en';

  static create(raw: unknown): IResult<Language> {
    const tag = normaliseTag(raw);
    if (!tag) return Result.fail(new InvalidLanguage(raw));
    return Result.ok(new Language({ tag }));
  }

  /** The language of every listing made before languages: English. */
  static default(): Language {
    return new Language({ tag: Language.DEFAULT_TAG });
  }

  get tag(): string {
    return this.value.tag;
  }

  /** The language alone, without its region: `fr` for `fr-CH`, and `fr` for `fr`. */
  get primary(): string {
    return this.value.tag.split('-')[0];
  }

  protected equalsValue(a: LanguageDetails, b: LanguageDetails): boolean {
    return a.tag === b.tag;
  }

  private constructor(details: LanguageDetails) {
    super(details);
  }
}

/** A tag of the header's ranked list: the languages a reader takes, by their `q` weight, highest first and then in the order written. */
function rankedTags(acceptLanguage: string | null | undefined): string[] {
  if (!acceptLanguage) return [];
  const entries: { tag: string; weight: number; order: number }[] = [];
  acceptLanguage.split(',').forEach((item, order) => {
    const [rawTag, ...params] = item.split(';').map(part => part.trim());
    // `*` names no language: it is the default, which is where the choice ends anyway.
    if (rawTag === '*') return;
    const tag = normaliseTag(rawTag);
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
 * The language a reader is given: the best match for their `Accept-Language` among the languages a listing has text in.
 * The header's languages are taken by their weight, highest first, then in the order written; for each in turn, a text in
 * exactly that tag, else a text in its language alone (`fr` for `fr-CH`), else a text in the same language with another
 * region, the first in alphabetical order of tags. `*`, no language of the header matched, or no header: the default
 * language, which the listing always has text in.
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
