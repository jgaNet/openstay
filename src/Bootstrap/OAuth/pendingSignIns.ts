import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import type { JWK } from 'oidc-provider';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';
import { Clock } from '@SharedKernel/Application/Clock';

import { OAUTH_SCHEMA } from './PostgresOAuthStore';

/**
 * The sign-ins waiting for their second factor (ADR 137), by interaction: the email and the password the person gave at the
 * first step, which the account accepted, held so that the second step asks for the code alone. Held in the database, so that
 * the second step finds them whichever copy of the API it reaches (ADR 220), for `ttlMs` at most, and dropped when the sign-in
 * ends either way. They are never stored in the clear nor sent back in a page: sealed with AES-256-GCM under a key derived from
 * the authorization server's signing key, which is configuration and never stored, so the database alone opens none of them.
 * A step that came too late, or after the signing key changed, asks for the password again.
 */
export interface PendingSignIn {
  email: string;
  password: string;
}

const PENDING_SIGN_INS_DDL = `
  CREATE TABLE IF NOT EXISTS oauth_pending_sign_ins (
    uid TEXT PRIMARY KEY,
    sealed TEXT NOT NULL,
    held_until TIMESTAMPTZ NOT NULL
  );
`;

export class PendingSignIns {
  readonly #key: Buffer;

  constructor(
    private readonly database: PostgresDatabase,
    signingKey: JWK,
    private readonly ttlMs = 5 * 60_000,
    private readonly clock: Clock = systemClock,
  ) {
    database.declare(OAUTH_SCHEMA, PENDING_SIGN_INS_DDL);
    const secret = String(signingKey.d ?? '');
    if (!secret) throw new Error('The signing key has no private part to seal the pending sign-ins with');
    this.#key = Buffer.from(hkdfSync('sha256', secret, 'akoste', 'pending sign-ins (ADR 220)', 32));
  }

  /** Holds the first step of `uid`'s sign-in, in place of any it held; the ones past their time are cleared. */
  async hold(uid: string, signIn: PendingSignIn): Promise<void> {
    const now = this.clock();
    const until = new Date(now.getTime() + this.ttlMs).toISOString();
    await this.database.exclusive(async () => {
      await this.database.run('DELETE FROM oauth_pending_sign_ins WHERE held_until <= ?', now.toISOString());
      await this.database.run(
        `INSERT INTO oauth_pending_sign_ins (uid, sealed, held_until) VALUES (?, ?, ?)
         ON CONFLICT (uid) DO UPDATE SET sealed = excluded.sealed, held_until = excluded.held_until`,
        uid,
        this.#seal(uid, signIn),
        until,
      );
    });
  }

  /** The first step of `uid`'s sign-in, while it is held and opens under the current key. */
  async of(uid: string): Promise<PendingSignIn | undefined> {
    const row = await this.database.get<{ sealed: string }>(
      'SELECT sealed FROM oauth_pending_sign_ins WHERE uid = ? AND held_until > ?',
      uid,
      this.clock().toISOString(),
    );
    return row ? this.#open(uid, row.sealed) : undefined;
  }

  async drop(uid: string): Promise<void> {
    await this.database.exclusive(() => this.database.run('DELETE FROM oauth_pending_sign_ins WHERE uid = ?', uid));
  }

  /** The interaction's uid is the cipher's associated data: a sealed step opens for its own interaction only. */
  #seal(uid: string, signIn: PendingSignIn): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
    cipher.setAAD(Buffer.from(uid));
    const body = Buffer.concat([cipher.update(JSON.stringify(signIn), 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), body].map(part => part.toString('base64url')).join('.');
  }

  #open(uid: string, sealed: string): PendingSignIn | undefined {
    try {
      const [iv, tag, body] = sealed.split('.').map(part => Buffer.from(part, 'base64url'));
      const decipher = createDecipheriv('aes-256-gcm', this.#key, iv);
      decipher.setAAD(Buffer.from(uid));
      decipher.setAuthTag(tag);
      const opened = JSON.parse(
        Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'),
      ) as PendingSignIn;
      return { email: opened.email, password: opened.password };
    } catch {
      // Sealed under another key, or altered: as if it were not held.
      return undefined;
    }
  }
}
