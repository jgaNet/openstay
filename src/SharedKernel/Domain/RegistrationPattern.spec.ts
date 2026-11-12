import { RegistrationPattern } from './RegistrationPattern';

const of = (text: string) => {
  const made = RegistrationPattern.create(text);
  if (made.isFailure()) throw new Error(`refused: ${text}`);
  return made.data;
};

describe('RegistrationPattern', () => {
  it('matches the whole number, as if written ^(?:pattern)$', () => {
    const pattern = of('[A-Z]{2}\\d{3}');

    expect(pattern.matches('AB123')).toBe(true);
    expect(pattern.matches('AB1234')).toBe(false);
    expect(pattern.matches('xAB123')).toBe(false);
    expect(pattern.matches('AB123 ')).toBe(false);
  });

  it('keeps the case of the letters: the pattern is case-sensitive', () => {
    expect(of('[A-Z]+').matches('abc')).toBe(false);
    expect(of('[A-Z]+').matches('ABC')).toBe(true);
  });

  it('takes alternatives as a whole: | inside the pattern does not leak out of the anchors', () => {
    const pattern = of('A|B');

    expect(pattern.matches('A')).toBe(true);
    expect(pattern.matches('B')).toBe(true);
    expect(pattern.matches('AB')).toBe(false);
    expect(pattern.matches('xA')).toBe(false);
  });

  it('is refused, as a Result, when the text is not a regular expression or is empty', () => {
    for (const text of ['[A-Z', '(', '', '*', 'a)|(b']) {
      const made = RegistrationPattern.create(text);
      expect(made.isFailure()).toBe(true);
      if (made.isSuccess()) return;
      expect(made.error.type).toBe('InvalidRegistrationPattern');
    }
  });

  it('keeps the text it was given', () => {
    expect(of('\\d{4}-[A-Z]{2}').text).toBe('\\d{4}-[A-Z]{2}');
  });
});
