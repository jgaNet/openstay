import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { chooseLanguage, normaliseLanguageTag } from '@SharedKernel/Domain/LanguageTag';

import { InvalidLanguage } from './ListingExceptions';

/** The reader's language among a listing's, by the rule every context follows (request 85, ADR 126). */
export { chooseLanguage };

/** The language a listing's text is written in, by its tag: a language of two or three letters, optionally a dash and a two-letter region. */
export interface LanguageDetails {
  /** The tag as stored: the language in lower case and the region in capitals, as `en`, `fr` or `en-GB`. */
  tag: string;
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
    const tag = normaliseLanguageTag(raw);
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
