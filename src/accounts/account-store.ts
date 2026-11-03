import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Database, isUniqueViolation } from '../database';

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

  async findById(id: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = $1', [id]);
    return row && toAccount(row);
  }

  /** The account whose email is `email`, whatever its case. */
  async findByEmail(email: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>('SELECT * FROM accounts WHERE lower(email) = lower($1)', [email]);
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

  async findByToken(token: string): Promise<Account | undefined> {
    const row = await this.db.get<AccountRow>(
      'SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE sessions.token_hash = $1',
      [hashToken(token)],
    );
    return row && toAccount(row);
  }
}
