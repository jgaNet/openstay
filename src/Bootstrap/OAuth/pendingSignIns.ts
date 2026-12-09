/**
 * The sign-ins waiting for their second factor (ADR 137), by interaction: the email and the password the person gave at the
 * first step, which the account accepted, held so that the second step asks for the code alone. They are kept in the process's
 * memory only, never stored nor sent back in a page, for `ttlMs` at most, and dropped when the sign-in ends either way. The API
 * runs as one process (deployments/k8s/base/api.yaml); one restarted, or a step that came too late, asks for the password again.
 */
export interface PendingSignIn {
  email: string;
  password: string;
}

export class PendingSignIns {
  readonly #held = new Map<string, PendingSignIn & { until: number }>();

  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly limit = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Holds the first step of `uid`'s sign-in, in place of any it held. */
  hold(uid: string, signIn: PendingSignIn): void {
    const now = this.now();
    for (const [key, held] of this.#held) if (held.until <= now) this.#held.delete(key);
    this.#held.delete(uid);
    // Past the limit, the oldest is dropped: its person is asked for the password again.
    if (this.#held.size >= this.limit) this.#held.delete(this.#held.keys().next().value!);
    this.#held.set(uid, { ...signIn, until: now + this.ttlMs });
  }

  /** The first step of `uid`'s sign-in, while it is held. */
  of(uid: string): PendingSignIn | undefined {
    const held = this.#held.get(uid);
    if (!held) return undefined;
    if (held.until <= this.now()) {
      this.#held.delete(uid);
      return undefined;
    }
    return { email: held.email, password: held.password };
  }

  drop(uid: string): void {
    this.#held.delete(uid);
  }
}
