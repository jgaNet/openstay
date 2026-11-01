import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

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

/** Whether `error` says a unique column already holds the value. Checked by shape: errors from the SQLite module come from another realm. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.includes('UNIQUE constraint failed')
  );
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Reads and writes accounts and sessions in the database. Tokens are kept only as hashes. */
export class AccountStore {
  constructor(private readonly db: DatabaseSync) {}

  create(email: string, passwordHash: string, roles: Role[]): string {
    const id = randomUUID();
    try {
      this.db
        .prepare('INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, email, passwordHash, JSON.stringify(roles), new Date().toISOString());
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new EmailTakenError();
      }
      throw error;
    }
    return id;
  }

  findByEmail(email: string): Account | undefined {
    const row = this.db.prepare('SELECT * FROM accounts WHERE email = ?').get(email) as AccountRow | undefined;
    return row && toAccount(row);
  }

  /** Opens a session for the account and returns its token. The token is shown once; only its hash is stored. */
  createSession(accountId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)')
      .run(hashToken(token), accountId, new Date().toISOString());
    return token;
  }

  findByToken(token: string): Account | undefined {
    const row = this.db
      .prepare(
        'SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE sessions.token_hash = ?',
      )
      .get(hashToken(token)) as AccountRow | undefined;
    return row && toAccount(row);
  }
}
