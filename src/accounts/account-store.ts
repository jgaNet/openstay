import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Database, isUniqueViolation } from '../database';
import { todayUtc } from '../listings/dates';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

export interface Account {
  readonly id: string;
  readonly email: string;
  readonly roles: Role[];
  readonly passwordHash: string;
}

interface AccountRow {
  id: string;
  email: string;
  password_hash: string;
  roles: string;
}

/** Thrown by `create` when another account already has the email, whatever its case. */
export class EmailTakenError extends Error {
  constructor() {
    super('an account with this email already exists');
  }
}

function toAccount(row: AccountRow): Account {
  return { id: row.id, email: row.email, roles: JSON.parse(row.roles) as Role[], passwordHash: row.password_hash };
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Reads and writes accounts and sessions in the database. Tokens are kept only as hashes. */
export class AccountStore {
  constructor(private readonly db: Database) {}

  async create(email: string, passwordHash: string, roles: Role[]): Promise<string> {
    const id = randomUUID();
    try {
      await this.db.run(
        'INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES ($1, $2, $3, $4, $5)',
        [id, email, passwordHash, JSON.stringify(roles), new Date().toISOString()],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new EmailTakenError();
      }
      throw error;
    }
    return id;
  }

  /** The account with `id`, unless it is closed: a closed account is found by no lookup. */
  async findById(id: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = $1 AND closed_at IS NULL', [id]);
    return row && toAccount(row);
  }

  /** The account whose email is `email`, whatever its case, unless it is closed. */
  async findByEmail(email: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>(
      'SELECT * FROM accounts WHERE lower(email) = lower($1) AND closed_at IS NULL',
      [email],
    );
    return row && toAccount(row);
  }

  /** Opens a session for the account and returns its token. The token is shown once; only its hash is stored. */
  async createSession(accountId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.run('INSERT INTO sessions (token_hash, account_id, created_at) VALUES ($1, $2, $3)', [
      hashToken(token),
      accountId,
      new Date().toISOString(),
    ]);
    return token;
  }

  /**
   * Closes the account, which its owner asked for, in one write transaction. It is refused, and nothing changes, while the
   * account has a stay to come: a booking confirmed, or requested and still waiting, whose check-out is after today, as
   * traveller or as host. Otherwise its sessions, holds, favourites and organisation memberships are gone, its listings are
   * archived, and its email and password are removed, so its email is free for a new account. Its bookings and their money
   * are kept. Answers whether the account was closed.
   */
  async close(accountId: string): Promise<boolean> {
    return this.db.transaction(async () => {
      const now = new Date().toISOString();
      const stayToCome = await this.db.get(
        `SELECT 1 FROM bookings
         WHERE (traveller_id = $1 OR host_id = $1) AND check_out > $2
           AND (status = 'confirmed' OR (status = 'requested' AND expires_at > $3))
         LIMIT 1`,
        [accountId, todayUtc(), now],
      );
      if (stayToCome !== undefined) {
        return false;
      }
      await this.db.run('DELETE FROM sessions WHERE account_id = $1', [accountId]);
      await this.db.run('DELETE FROM holds WHERE traveller_id = $1', [accountId]);
      await this.db.run('DELETE FROM favourites WHERE account_id = $1', [accountId]);
      await this.db.run('DELETE FROM organisation_members WHERE account_id = $1', [accountId]);
      await this.db.run("UPDATE listings SET status = 'archived' WHERE host_id = $1 AND status <> 'archived'", [
        accountId,
      ]);
      // The placeholder email is unique, as every email is, and has no '@', so no one can sign up with it.
      await this.db.run(
        "UPDATE accounts SET email = 'closed:' || id, password_hash = '', closed_at = $2 WHERE id = $1 AND closed_at IS NULL",
        [accountId, now],
      );
      return true;
    });
  }

  async findByToken(token: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>(
      `SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id
       WHERE sessions.token_hash = $1 AND accounts.closed_at IS NULL`,
      [hashToken(token)],
    );
    return row && toAccount(row);
  }
}
