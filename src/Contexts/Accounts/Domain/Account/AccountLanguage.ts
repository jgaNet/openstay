import { DomainEvent, IResult, Result, ValueObject } from '@Architecture/Domain';

import { MalformedLanguage } from './AccountLanguageExceptions';

/** The language an account reads in until it sets one (feature 86). */
export const DEFAULT_LANGUAGE = 'en';

/** A tag of two or three letters, optionally a dash and a two-letter region: `en`, `fr`, `ja`, `en-GB`. */
const LANGUAGE_TAG = /^([A-Za-z]{2,3})(?:-([A-Za-z]{2}))?$/;

/**
 * The language an account reads its notices in (feature 86). The tag is checked here and nowhere else; it is kept with the language
 * in lower case and the region in capitals, so `EN-gb` and `en-GB` are one language. `value` is the tag as kept.
 */
export class AccountLanguage extends ValueObject<string> {
  static create(tag: string): IResult<AccountLanguage> {
    const match = LANGUAGE_TAG.exec(tag);
    if (!match) return Result.fail(new MalformedLanguage(tag));

    const [, language, region] = match;
    return Result.ok(
      new AccountLanguage(region ? `${language.toLowerCase()}-${region.toUpperCase()}` : language.toLowerCase()),
    );
  }

  static default(): AccountLanguage {
    return new AccountLanguage(DEFAULT_LANGUAGE);
  }

  private constructor(value: string) {
    super(value);
  }
}

/** An account changed the language it reads in (feature 86). Recorded only when the language is a different one. */
export class LanguageSetEvent extends DomainEvent<{ accountId: string; language: string }> {}
