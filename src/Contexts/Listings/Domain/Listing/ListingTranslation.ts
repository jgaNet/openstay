import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { Language } from './Language';
import { InvalidDescription, InvalidTitle } from './ListingExceptions';
import { ListingDescription } from './ListingDescription';

/** A listing's description has at most this many characters; it may be empty. */
export const DESCRIPTION_MAX_LENGTH = 5000;

/** The description of a listing as the host wrote it, in any language: 0 to 5,000 characters, kept as given. */
export function checkDescriptionText(raw: unknown): IResult<string> {
  if (typeof raw !== 'string' || [...raw].length > DESCRIPTION_MAX_LENGTH)
    return Result.fail(new InvalidDescription(raw));
  return Result.ok(raw);
}

export interface ListingTranslationDetails {
  language: Language;
  /** Trimmed, 1 to 100 characters, not only spaces: the same rule as the listing's own title. */
  title: string;
  description: string;
}

/**
 * What a listing says in one language: its title and its description. The default language's text is the listing's own;
 * every other language's is kept as a translation, and the aggregate says which is which. Both values are checked here, so
 * a translation that exists is one a listing may hold.
 */
export class ListingTranslation extends ValueObject<ListingTranslationDetails> {
  static create({
    language,
    title,
    description,
  }: {
    language: Language;
    title: unknown;
    description: unknown;
  }): IResult<ListingTranslation> {
    const trimmed = typeof title === 'string' ? title.trim() : '';
    if (!trimmed || [...trimmed].length > ListingDescription.TITLE_MAX_LENGTH)
      return Result.fail(new InvalidTitle(title));
    const text = checkDescriptionText(description);
    if (text.isFailure()) return Result.fail(text.error);
    return Result.ok(new ListingTranslation({ language, title: trimmed, description: text.data }));
  }

  get language(): Language {
    return this.value.language;
  }

  get title(): string {
    return this.value.title;
  }

  get description(): string {
    return this.value.description;
  }

  protected equalsValue(a: ListingTranslationDetails, b: ListingTranslationDetails): boolean {
    return a.language.equals(b.language) && a.title === b.title && a.description === b.description;
  }

  private constructor(details: ListingTranslationDetails) {
    super(details);
  }
}
