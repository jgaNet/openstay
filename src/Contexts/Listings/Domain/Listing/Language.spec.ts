import { Language, chooseLanguage } from './Language';

const tag = (raw: string) => (Language.create(raw).data as Language).tag;

describe('Language (feature 85)', () => {
  it('accepts a tag of two or three letters, and a region of two letters, in any case, and keeps it in the form of the spec', () => {
    expect(tag('en')).toBe('en');
    expect(tag('FR')).toBe('fr');
    expect(tag('EN-gb')).toBe('en-GB');
    expect(tag('pt-BR')).toBe('pt-BR');
    expect(tag('cmn')).toBe('cmn');
  });

  it('refuses anything else', () => {
    for (const raw of ['', 'e', 'english', 'en-', 'en-GBR', 'en_GB', 'en GB', ' en', 'en-1', 42, null]) {
      expect(Language.create(raw).isFailure()).toBe(true);
    }
  });

  it('is English by default, and its primary language is the language without its region', () => {
    expect(Language.default().tag).toBe('en');
    expect((Language.create('fr-CH').data as Language).primary).toBe('fr');
  });
});

describe('chooseLanguage (feature 85)', () => {
  it('gives the default when there is no header, when the header has only *, and when no language of it matches', () => {
    expect(chooseLanguage(null, ['en', 'fr'], 'en')).toBe('en');
    expect(chooseLanguage('*', ['en', 'fr'], 'en')).toBe('en');
    expect(chooseLanguage('it, ja;q=0.4', ['en', 'fr'], 'en')).toBe('en');
    expect(chooseLanguage('', ['fr', 'en'], 'fr')).toBe('fr');
  });

  it('takes the header by its weight, highest first, then in the order written, and never a language weighted 0', () => {
    expect(chooseLanguage('de;q=0.5, fr', ['de', 'fr', 'en'], 'en')).toBe('fr');
    expect(chooseLanguage('de;q=0.5, fr;q=0.9', ['de', 'fr', 'en'], 'en')).toBe('fr');
    expect(chooseLanguage('fr;q=0, de', ['de', 'fr', 'en'], 'en')).toBe('de');
    expect(chooseLanguage('fr;q=0', ['fr', 'en'], 'en')).toBe('en');
  });

  it('takes the exact tag first, then the language alone, then the first other region in alphabetical order', () => {
    expect(chooseLanguage('fr-CH', ['fr', 'fr-CH', 'fr-BE'], 'en')).toBe('fr-CH');
    expect(chooseLanguage('fr-CH', ['fr', 'fr-BE'], 'en')).toBe('fr');
    expect(chooseLanguage('fr-CH', ['fr-CA', 'fr-BE'], 'en')).toBe('fr-BE');
    expect(chooseLanguage('fr', ['fr-CH', 'fr-BE'], 'en')).toBe('fr-BE');
  });

  it('gives the example of the spec: de-CH for it, de;q=0.8, fr;q=0.5 on a listing in en, fr and de-CH', () => {
    expect(chooseLanguage('it, de;q=0.8, fr;q=0.5', ['en', 'fr', 'de-CH'], 'en')).toBe('de-CH');
  });

  it('matches the header regardless of its case', () => {
    expect(chooseLanguage('DE-ch', ['de-CH', 'en'], 'en')).toBe('de-CH');
  });
});
