import { SignInAttempts } from './SignInAttempts';

describe('The sign-in of the authorization server, held against guessing (ADR 137)', () => {
  it('refuses an email past five failures in fifteen minutes, whatever its case, and only that email', () => {
    let now = 0;
    const attempts = new SignInAttempts(5, 15 * 60_000, () => now);
    for (let n = 0; n < 5; n++) {
      expect(attempts.allowed('Ana@Example.com')).toBe(true);
      attempts.failed('ana@example.com ');
    }
    expect(attempts.allowed('ana@example.com')).toBe(false);
    expect(attempts.allowed('ben@example.com')).toBe(true);

    now += 15 * 60_000 + 1;
    expect(attempts.allowed('ana@example.com')).toBe(true);
  });

  it('forgets the failures of an email that signs in', () => {
    const attempts = new SignInAttempts(2);
    attempts.failed('ana@example.com');
    attempts.succeeded('ana@example.com');
    attempts.failed('ana@example.com');
    expect(attempts.allowed('ana@example.com')).toBe(true);
  });
});
