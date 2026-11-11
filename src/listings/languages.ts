import { Refusal } from '../errors';

/** The language a listing's own title and description are in until its host makes another one the default (request 85). */
export const DEFAULT_LANGUAGE = 'en';

/** The most characters a listing's description may have (request 85). */
export const MAX_DESCRIPTION_LENGTH = 5000;

/** A language tag: two or three letters, optionally a dash and a two-letter region, in any case as it is sent. */
const TAG = /^([a-z]{2,3})(?:-([a-z]{2}))?$/i;

/** A weight as an Accept-Language header writes it: 0 to 1, with at most three decimals. */
const WEIGHT = /^q=(0(\.\d{0,3})?|1(\.0{0,3})?)$/i;

/**
 * The tag in the form listings keep it: the language in lower case and the region in capitals (`EN-gb` is `en-GB`), or `undefined`
 * when the text is not a language tag.
 */
export function languageTag(text: unknown): string | undefined {
  const match = typeof text === 'string' ? TAG.exec(text) : null;
  if (match === null) {
    return undefined;
  }
  const [, language, region] = match;
  return region === undefined ? language.toLowerCase() : `${language.toLowerCase()}-${region.toUpperCase()}`;
}

/** Checks a language a host names: a tag as `languageTag` reads it. Anything else is refused (422). */
export function checkLanguage(input: unknown): string {
  const tag = languageTag(input);
  if (tag === undefined) {
    throw new Refusal(
      422,
      'a language is a tag of two or three letters, optionally a dash and a two-letter region, such as en or pt-BR',
    );
  }
  return tag;
}

/** A listing's text in one language: its title and its description. */
export interface Text {
  language: string;
  title: string;
  description: string;
}

/** Orders texts or tags alphabetically, by their tags. */
export function byLanguage(a: { language: string }, b: { language: string }): number {
  return a.language < b.language ? -1 : a.language > b.language ? 1 : 0;
}

/**
 * The languages an Accept-Language header asks for, best first: by weight (1 when none is given), then in the order written.
 * A weight of 0 means not wanted, and an entry that is not a language, or a weight that is not a number from 0 to 1, is
 * left out. `*` stays as `*`.
 */
export function wantedLanguages(header: string | undefined): string[] {
  if (header === undefined) {
    return [];
  }
  const wanted: { tag: string; weight: number; order: number }[] = [];
  header.split(',').forEach((entry, order) => {
    const [range, ...parameters] = entry.split(';').map(part => part.trim());
    const weights = parameters.filter(parameter => /^q=/i.test(parameter));
    if (weights.length > 1 || (weights.length === 1 && !WEIGHT.test(weights[0]))) {
      return;
    }
    const weight = weights.length === 1 ? Number(weights[0].slice(2)) : 1;
    const tag = range === '*' ? '*' : languageTag(range);
    if (tag === undefined || weight === 0) {
      return;
    }
    wanted.push({ tag, weight, order });
  });
  return wanted.sort((a, b) => b.weight - a.weight || a.order - b.order).map(({ tag }) => tag);
}

/**
 * The language a reader gets a listing in: the best match for the header among the `available` languages (the default
 * included). For each language the header asks for, in turn: the text in exactly that tag; else the text in its language
 * alone (`fr` for `fr-CH`); else the text in the same language with another region, the first in alphabetical order.
 * `*`, no match, or no header gives the `defaultLanguage`.
 */
export function languageFor(available: readonly string[], defaultLanguage: string, header: string | undefined): string {
  for (const tag of wantedLanguages(header)) {
    if (tag === '*') {
      break;
    }
    if (available.includes(tag)) {
      return tag;
    }
    const language = tag.split('-')[0];
    if (language !== tag && available.includes(language)) {
      return language;
    }
    const otherRegion = available.filter(candidate => candidate.startsWith(`${language}-`)).sort();
    if (otherRegion.length > 0) {
      return otherRegion[0];
    }
  }
  return defaultLanguage;
}
