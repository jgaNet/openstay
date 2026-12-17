import { ISignInFailures } from '@Contexts/Accounts/Application/Ports/ISignInFailures';

import { SignInAttempts } from './SignInAttempts';

/** The failures kept in the test's memory, as the database keeps them (PostgresSignInFailures has its own spec). */
class InMemorySignInFailures implements ISignInFailures {
  readonly #failures = new Map<string, number[]>();

  async of(key: string, since: Date, now: Date): Promise<Date[]> {
    return (this.#failures.get(key) ?? [])
      .filter(time => time > since.getTime() && time <= now.getTime())
      .map(time => new Date(time));
  }

  async add(key: string, at: Date, since: Date, keep: number): Promise<void> {
    const kept = (this.#failures.get(key) ?? []).filter(time => time > since.getTime());
    this.#failures.set(key, [...kept, at.getTime()].slice(-keep));
  }

  async forget(key: string): Promise<void> {
    this.#failures.delete(key);
  }
}

describe('The sign-in of the authorization server, held against guessing (ADR 137)', () => {
  it('refuses an email past five failures in fifteen minutes, whatever its case, and only that email', async () => {
    let now = 0;
    const attempts = new SignInAttempts(new InMemorySignInFailures(), () => new Date(now), 5, 15 * 60_000);
    for (let n = 0; n < 5; n++) {
      now += 1;
      expect(await attempts.allowed('Ana@Example.com')).toBe(true);
      await attempts.failed('ana@example.com ');
    }
    expect(await attempts.allowed('ana@example.com')).toBe(false);
    expect(await attempts.allowed('ben@example.com')).toBe(true);

    now += 15 * 60_000 + 1;
    expect(await attempts.allowed('ana@example.com')).toBe(true);
  });

  it('past the limit, waits a delay that doubles with each failure, never more than the window (ADR 155)', async () => {
    let now = 0;
    const attempts = new SignInAttempts(new InMemorySignInFailures(), () => new Date(now), 5, 15 * 60_000, 30_000);
    for (let n = 0; n < 5; n++) await attempts.failed('ana@example.com');

    now = 29_999;
    expect(await attempts.allowed('ana@example.com')).toBe(false);
    now = 30_000;
    expect(await attempts.allowed('ana@example.com')).toBe(true);

    await attempts.failed('ana@example.com');
    now += 59_999;
    expect(await attempts.allowed('ana@example.com')).toBe(false);
    now += 1;
    expect(await attempts.allowed('ana@example.com')).toBe(true);
  });

  it('forgets the failures of an email that signs in', async () => {
    const attempts = new SignInAttempts(new InMemorySignInFailures(), () => new Date(1_000), 2);
    await attempts.failed('ana@example.com');
    await attempts.succeeded('ana@example.com');
    await attempts.failed('ana@example.com');
    expect(await attempts.allowed('ana@example.com')).toBe(true);
  });
});
