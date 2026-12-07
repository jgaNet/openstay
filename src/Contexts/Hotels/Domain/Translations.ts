import { chooseLanguage } from '@SharedKernel/Domain/LanguageTag';

/** A room type's name and description in a language other than its own, the language a tag (`fr`, `en-GB`). */
export interface RoomTypeTranslation {
  language: string;
  name: string;
  description: string;
}

/** An establishment's description in a language other than its own, the language a tag (`fr`, `en-GB`). */
export interface EstablishmentTranslation {
  language: string;
  description: string;
}

/** The translations with `translation` in its language: the one it had there replaced in its place, or added last. A copy. */
export function withTranslation<T extends { language: string }>(translations: readonly T[], translation: T): T[] {
  return translations.some(each => each.language === translation.language)
    ? translations.map(each => (each.language === translation.language ? { ...translation } : { ...each }))
    : [...translations.map(each => ({ ...each })), { ...translation }];
}

/**
 * The text a reader is given (ADR 126): among the text's own language and its translations, the one their `Accept-Language` matches
 * best, by the rule a listing follows (request 85); none matches, or no header, the text's own. A text whose own language is not known
 * (made before it had one) is answered as it is when no translation matches, with a null language.
 */
export function readIn<T extends object>(
  acceptLanguage: string | null | undefined,
  own: T & { language: string | null },
  translations: readonly (T & { language: string })[],
): T & { language: string | null } {
  const available = [...(own.language === null ? [] : [own.language]), ...translations.map(each => each.language)];
  const chosen = chooseLanguage(acceptLanguage, available, own.language ?? '');
  if (chosen === '' || chosen === own.language) return own;
  return translations.find(each => each.language === chosen) ?? own;
}
