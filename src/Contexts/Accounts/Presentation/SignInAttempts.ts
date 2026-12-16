/**
 * A sign-in held against guessing, by whichever door the person comes in — the API's `POST /v1/accounts/login` and the
 * authorization server's page (ADR 137) count in the same instance, so that one is no way around the other. Past `limit` failures in `windowMs` for one email,
 * the sign-in of that email waits after each failure, a delay that doubles with each one (`firstDelayMs`, then twice it, and so on, never
 * more than the window: ADR 155), and is refused meanwhile with the same answer as a wrong password, before the password is
 * checked. A stranger's guesses slow the person down for seconds, not for the whole window, and the guesses stay as few. A wrong password counts, and so does a second proof that does not prove the sign-in. A success forgets the failures. Counted by email and not by address: behind the platform's proxy every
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
    private readonly firstDelayMs = 30_000,
  ) {}

  /** Whether a sign-in for `email` may be tried now. */
  allowed(email: string): boolean {
    const key = keyOf(email);
    const times = this.times(key);
    if (times.length) this.#failures.set(key, times);
    else this.#failures.delete(key);
    if (times.length < this.limit) return true;
    const delay = Math.min(this.firstDelayMs * 2 ** (times.length - this.limit), this.windowMs);
    return this.now() - times[times.length - 1] >= delay;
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
