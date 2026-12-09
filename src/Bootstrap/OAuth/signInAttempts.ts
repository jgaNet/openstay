/**
 * The sign-in of the authorization server, held against guessing (ADR 137): past `limit` failures in `windowMs` for one email,
 * the sign-in of that email is refused for the rest of the window with the same answer as a wrong password, before the
 * password is checked. A success forgets the failures. Counted by email and not by address: behind the platform's proxy every
 * person reaches the server from the same few addresses, and counting those would refuse everyone after a stranger's
 * mistakes. Kept in this process's memory: each instance counts its own, which slows guessing down without being a promise
 * across instances.
 */
export class SignInAttempts {
  readonly #failures = new Map<string, number[]>();

  constructor(
    private readonly limit = 5,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether a sign-in for `email` may be tried now. */
  allowed(email: string): boolean {
    const key = keyOf(email);
    const times = this.times(key);
    if (times.length) this.#failures.set(key, times);
    else this.#failures.delete(key);
    return times.length < this.limit;
  }

  failed(email: string): void {
    const key = keyOf(email);
    this.#failures.set(key, [...this.times(key), this.now()]);
  }

  succeeded(email: string): void {
    this.#failures.delete(keyOf(email));
  }

  private times(key: string): number[] {
    const since = this.now() - this.windowMs;
    return (this.#failures.get(key) ?? []).filter(time => time > since);
  }
}

const keyOf = (email: string) => email.trim().toLowerCase();
