import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * Signed tokens: `<accountId>.<expiry>.<signature>`, base64url, signed with HMAC-SHA256. The
 * secret is `TOKEN_SECRET` when it is given; otherwise one is made once and kept in the database,
 * so that a token outlives a restart of the server on the same file.
 */
export class HmacTokens implements ITokens {
  static readonly LIFETIME_SECONDS = 7 * 24 * 3600;
  readonly #secret: Buffer;

  constructor(
    source: SqliteDataSource,
    secret: string | undefined = process.env.TOKEN_SECRET,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.#secret = secret ? Buffer.from(secret) : HmacTokens.storedSecret(source);
  }

  issue(accountId: string): string {
    const expiry = Math.floor(this.now().getTime() / 1000) + HmacTokens.LIFETIME_SECONDS;
    const body = `${Buffer.from(accountId).toString('base64url')}.${expiry}`;
    return `${body}.${this.sign(body)}`;
  }

  accountOf(token: string): string | null {
    const [id, expiry, signature] = token.split('.');
    if (!id || !expiry || !signature) return null;
    const expected = Buffer.from(this.sign(`${id}.${expiry}`));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    if (Number(expiry) * 1000 < this.now().getTime()) return null;
    return Buffer.from(id, 'base64url').toString() || null;
  }

  private sign(body: string): string {
    return createHmac('sha256', this.#secret).update(body).digest('base64url');
  }

  private static storedSecret({ database }: SqliteDataSource): Buffer {
    database.exec(
      'CREATE TABLE IF NOT EXISTS token_secret (id INTEGER PRIMARY KEY CHECK (id = 1), secret TEXT NOT NULL)',
    );
    database
      .prepare('INSERT OR IGNORE INTO token_secret (id, secret) VALUES (1, ?)')
      .run(randomBytes(32).toString('base64'));
    const { secret } = database.prepare('SELECT secret FROM token_secret WHERE id = 1').get() as { secret: string };
    return Buffer.from(secret, 'base64');
  }
}
