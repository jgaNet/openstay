import { errors } from 'oidc-provider';
import type { Adapter, AdapterPayload } from 'oidc-provider';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';

/** The schema the authorization server's records are kept in (ADR 137): the protocol's, beside the contexts', none of them an aggregate. */
export const OAUTH_SCHEMA = 'oauth';

/**
 * One row per record the protocol keeps (an authorization code, a refresh token, a grant, a registered client, a session, an
 * interaction), by the library's model name and its id: the payload as the library hands it, the grant and the interaction it
 * belongs to, when it lapses and when it was used. And one row per grant made on a consent: the account, the client and the
 * session epoch the person signed in at, which every token of the grant carries and is held to.
 */
export const OAUTH_DDL = `
  CREATE TABLE IF NOT EXISTS oauth_records (
    model TEXT NOT NULL,
    id TEXT NOT NULL,
    payload TEXT NOT NULL,
    grant_id TEXT,
    uid TEXT,
    user_code TEXT,
    expires_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    PRIMARY KEY (model, id)
  );
  CREATE INDEX IF NOT EXISTS oauth_records_grant ON oauth_records (grant_id);
  CREATE INDEX IF NOT EXISTS oauth_records_uid ON oauth_records (model, uid);
  CREATE TABLE IF NOT EXISTS oauth_grant_epochs (
    grant_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    session_epoch INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS oauth_grant_epochs_pair ON oauth_grant_epochs (account_id, client_id);
`;

type Row = { payload: string; consumed_at: string | Date | null; expires_at: string | Date | null };

/**
 * The store of Akoste's authorization server (ADR 137), over the one database: the library's adapter for each of its models,
 * and what Akoste adds to a grant (its session epoch) and asks of the grants (to forget an account's, when the person revokes
 * a client). The library's writes run in a write turn of their own, outside any transaction of a request: the protocol's
 * records are not part of what a command decides; forgetting a revoked client's grants runs in the reaction's transaction. A record past its time reads as none, and lapsed ones are cleared as interactions are made.
 */
export class PostgresOAuthStore {
  constructor(readonly database: PostgresDatabase) {
    database.declare(OAUTH_SCHEMA, OAUTH_DDL);
  }

  /** The library's adapter for one of its models. */
  adapter(model: string): Adapter {
    return new ModelAdapter(this.database, model);
  }

  /** Keeps the account, the client and the session epoch of a grant made on a consent. */
  async keepGrant(grantId: string, accountId: string, clientId: string, sessionEpoch: number): Promise<void> {
    await this.database.exclusive(() =>
      this.database.run(
        `INSERT INTO oauth_grant_epochs (grant_id, account_id, client_id, session_epoch) VALUES (?, ?, ?, ?)
         ON CONFLICT (grant_id) DO UPDATE SET session_epoch = EXCLUDED.session_epoch`,
        grantId,
        accountId,
        clientId,
        sessionEpoch,
      ),
    );
  }

  /** The session epoch the grant was made at; null for a grant Akoste did not make on a consent. */
  async epochOf(grantId: string): Promise<number | null> {
    const row = await this.database.get<{ session_epoch: number }>(
      'SELECT session_epoch FROM oauth_grant_epochs WHERE grant_id = ?',
      grantId,
    );
    return row ? Number(row.session_epoch) : null;
  }

  /**
   * Deletes every grant the account gave the client, with what each holds (its refresh tokens, its codes). Called from the
   * reaction to a revocation, which runs in a transaction of its own and holds the write turn: the deletes are part of it.
   */
  async forget(accountId: string, clientId: string): Promise<void> {
    const grants = await this.database.all<{ grant_id: string }>(
      'SELECT grant_id FROM oauth_grant_epochs WHERE account_id = ? AND client_id = ?',
      accountId,
      clientId,
    );
    for (const { grant_id: grantId } of grants) {
      await this.database.run(
        'DELETE FROM oauth_records WHERE grant_id = ? OR (model = ? AND id = ?)',
        grantId,
        'Grant',
        grantId,
      );
      await this.database.run('DELETE FROM oauth_grant_epochs WHERE grant_id = ?', grantId);
    }
  }
}

class ModelAdapter implements Adapter {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly model: string,
  ) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn?: number): Promise<void> {
    // The authorization server's records expire on the machine's time, which the database's now() compares them to.
    const expiresAt = expiresIn ? new Date(systemClock().getTime() + expiresIn * 1000).toISOString() : null;
    await this.database.exclusive(async () => {
      if (this.model === 'Interaction') await this.database.run('DELETE FROM oauth_records WHERE expires_at < now()');
      await this.database.run(
        `INSERT INTO oauth_records (model, id, payload, grant_id, uid, user_code, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (model, id) DO UPDATE SET payload = EXCLUDED.payload, grant_id = EXCLUDED.grant_id, uid = EXCLUDED.uid,
           user_code = EXCLUDED.user_code, expires_at = EXCLUDED.expires_at`,
        this.model,
        id,
        JSON.stringify(payload),
        payload.grantId ?? null,
        payload.uid ?? null,
        payload.userCode ?? null,
        expiresAt,
      );
    });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    return this.read('id = ?', id);
  }

  async findByUid(uid: string): Promise<AdapterPayload | undefined> {
    return this.read('uid = ?', uid);
  }

  async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
    return this.read('user_code = ?', userCode);
  }

  /**
   * Spends a code or a refresh token once. The library reads it, sees it unspent, then spends it: two requests with the same one,
   * on two replicas or two connections, both read it unspent. The spending is the one statement that decides: the second finds it
   * spent, and is answered as the library answers a reuse it sees, with the grant revoked and `invalid_grant` (RFC 6749 §4.1.2,
   * RFC 9700 §4.14): whoever holds a copy of it holds nothing more.
   */
  async consume(id: string): Promise<void> {
    const spent = await this.database.exclusive(() =>
      this.database.all<{ grant_id: string | null }>(
        'UPDATE oauth_records SET consumed_at = now() WHERE model = ? AND id = ? AND consumed_at IS NULL RETURNING grant_id',
        this.model,
        id,
      ),
    );
    if (spent.length > 0) return;
    const row = await this.database.get<{ grant_id: string | null }>(
      'SELECT grant_id FROM oauth_records WHERE model = ? AND id = ?',
      this.model,
      id,
    );
    const grantId = row?.grant_id;
    if (grantId) {
      // The grant and all it holds, its epoch with it: the access tokens it issued prove nothing more at the resource.
      await this.database.exclusive(async () => {
        await this.database.run(
          'DELETE FROM oauth_records WHERE grant_id = ? OR (model = ? AND id = ?)',
          grantId,
          'Grant',
          grantId,
        );
        await this.database.run('DELETE FROM oauth_grant_epochs WHERE grant_id = ?', grantId);
      });
    }
    throw new errors.InvalidGrant(`${this.model} already consumed`);
  }

  async destroy(id: string): Promise<void> {
    await this.database.exclusive(() =>
      this.database.run('DELETE FROM oauth_records WHERE model = ? AND id = ?', this.model, id),
    );
  }

  /**
   * The library revokes a grant model by model, on a reuse it sees itself (a code read already spent): its epoch goes with the
   * first, so the access tokens the grant issued prove nothing more at the resource either, whichever request spent it.
   */
  async revokeByGrantId(grantId: string): Promise<void> {
    await this.database.exclusive(async () => {
      await this.database.run('DELETE FROM oauth_records WHERE model = ? AND grant_id = ?', this.model, grantId);
      await this.database.run('DELETE FROM oauth_grant_epochs WHERE grant_id = ?', grantId);
    });
  }

  private async read(where: string, value: string): Promise<AdapterPayload | undefined> {
    const row = await this.database.get<Row>(
      `SELECT payload, consumed_at, expires_at FROM oauth_records
       WHERE model = ? AND ${where} AND (expires_at IS NULL OR expires_at > now())`,
      this.model,
      value,
    );
    if (!row) return undefined;
    const payload = JSON.parse(row.payload) as AdapterPayload;
    return row.consumed_at ? { ...payload, consumed: Math.floor(new Date(row.consumed_at).getTime() / 1000) } : payload;
  }
}
