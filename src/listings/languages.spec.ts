import { checkLanguage, languageFor, languageTag, wantedLanguages } from './languages';

describe('language tags', () => {
  it('reads a language of two or three letters, with an optional two-letter region, in the form listings keep', () => {
    expect(languageTag('en')).toBe('en');
    expect(languageTag('FR')).toBe('fr');
    expect(languageTag('EN-gb')).toBe('en-GB');
    expect(languageTag('pt-BR')).toBe('pt-BR');
    expect(languageTag('haw')).toBe('haw');
  });

  it('reads nothing else as a tag', () => {
    for (const text of [
      '',
      'e',
      'english',
      'en_GB',
      'en-GBR',
      'en-1',
      'en-',
      ' en',
      'en ',
      'en-GB-x',
      1,
      null,
      undefined,
    ]) {
      expect(languageTag(text)).toBeUndefined();
    }
  });

  it('refuses a language that is not a tag with a 422', () => {
    expect(checkLanguage('de-ch')).toBe('de-CH');
    let refused: unknown;
    try {
      checkLanguage('deutsch');
    } catch (error) {
      refused = error;
    }
    expect(refused).toMatchObject({ statusCode: 422 });
  });
});

describe('the languages an Accept-Language header asks for', () => {
  it('takes them by weight, highest first, then in the order written', () => {
    expect(wantedLanguages('it, de;q=0.8, fr;q=0.5')).toEqual(['it', 'de', 'fr']);
    expect(wantedLanguages('de;q=0.5, fr, en;q=0.5')).toEqual(['fr', 'de', 'en']);
    expect(wantedLanguages('de;q=0.25, fr;q=0.5')).toEqual(['fr', 'de']);
  });

  it('leaves out a weight of 0, a tag that is not one, and a weight that is not a number from 0 to 1', () => {
    expect(wantedLanguages('fr;q=0, de')).toEqual(['de']);
    expect(wantedLanguages('english, de')).toEqual(['de']);
    expect(wantedLanguages('fr;q=abc, de')).toEqual(['de']);
    expect(wantedLanguages('fr;q=2, de')).toEqual(['de']);
  });

  it('keeps the wildcard, and reads nothing when there is no header', () => {
    expect(wantedLanguages('*;q=0.1, fr')).toEqual(['fr', '*']);
    expect(wantedLanguages(undefined)).toEqual([]);
  });
});

describe('the language a reader gets', () => {
  // A listing in en (the default), fr and de-CH.
  const available = ['en', 'fr', 'de-CH'];

  it('is the text in exactly the language asked for', () => {
    expect(languageFor(available, 'en', 'fr')).toBe('fr');
  });

  it('is the text in the language alone when the region is not there (fr for fr-CH)', () => {
    expect(languageFor(available, 'en', 'fr-CH')).toBe('fr');
  });

  it('is the text in the same language with another region, the first in alphabetical order (fr-BE for fr or fr-CH)', () => {
    expect(languageFor(['en', 'fr-CH', 'fr-BE'], 'en', 'fr')).toBe('fr-BE');
    expect(languageFor(['en', 'fr-CH', 'fr-BE'], 'en', 'fr-CA')).toBe('fr-BE');
  });

  it('is the best match of the header: the example of the request answers de-CH', () => {
    expect(languageFor(available, 'en', 'it, de;q=0.8, fr;q=0.5')).toBe('de-CH');
  });

  it('is the default language for a wildcard, for no match, and for no header', () => {
    expect(languageFor(available, 'en', '*')).toBe('en');
    expect(languageFor(available, 'en', 'it, ja')).toBe('en');
    expect(languageFor(available, 'en', undefined)).toBe('en');
    expect(languageFor(available, 'en', '')).toBe('en');
  });

  it('does not match a language asked for with a weight of 0', () => {
    expect(languageFor(available, 'en', 'fr;q=0')).toBe('en');
  });

  it('stops at the wildcard when it comes before a language of lower weight', () => {
    expect(languageFor(available, 'en', '*, fr;q=0.5')).toBe('en');
    expect(languageFor(available, 'en', 'fr;q=0.5, *;q=0.4')).toBe('fr');
  });
});
