import { Clock } from '@Architecture/Application';

import { ISignInFailures } from '@Contexts/Accounts/Application/Ports/ISignInFailures';

/**
 * A sign-in held against guessing, by whichever door the person comes in — the API's `POST /v1/accounts/login` and the
 * authorization server's page (ADR 137) count in the same failures, so that one is no way around the other, and so does a password
 * confirmed before bank details change (ADR 156). Past `limit` failures in `windowMs` for one email, the sign-in of that email waits
 * after each failure, a delay that doubles with each one (`firstDelayMs`, then twice it, and so on, never more than the window:
 * ADR 155), and is refused meanwhile with the same answer as a wrong password, before the password is checked. A stranger's guesses
 * slow the person down for seconds, not for the whole window, and the guesses stay as few. A wrong password counts, and so does a
 * second proof that does not prove the sign-in. A success forgets the failures. Counted by email and not by address: behind the
 * platform's proxy every person reaches the server from the same few addresses, and counting those would refuse everyone after a
 * stranger's mistakes. The failures are kept where `failures` keeps them — the database, shared by every instance and kept across a
 * restart (ADR 159) — and the time is the application's clock.
 */
export class SignInAttempts {
  constructor(
    private readonly failures: ISignInFailures,
    private readonly clock: Clock,
    private readonly limit = 5,
    private readonly windowMs = 15 * 60_000,
    private readonly firstDelayMs = 30_000,
  ) {}

  /** Whether a sign-in for `email` may be tried now. */
  async allowed(email: string): Promise<boolean> {
    const now = this.clock();
    const times = await this.failures.of(keyOf(email), this.#since(now), now);
    if (times.length < this.limit) return true;
    const delay = Math.min(this.firstDelayMs * 2 ** (times.length - this.limit), this.windowMs);
    return now.getTime() - times[times.length - 1].getTime() >= delay;
  }

  async failed(email: string): Promise<void> {
    const now = this.clock();
    // Past the limit plus a dozen, the delay is the window already: older failures change nothing.
    await this.failures.add(keyOf(email), now, this.#since(now), this.limit + 12);
  }

  async succeeded(email: string): Promise<void> {
    await this.failures.forget(keyOf(email));
  }

  #since(now: Date): Date {
    return new Date(now.getTime() - this.windowMs);
  }
}

const keyOf = (email: string) => email.trim().toLowerCase();
