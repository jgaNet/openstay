import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, verifyPassword } from './passwords';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

export interface Account {
  id: string;
  email: string;
  roles: Role[];
}

export interface NewAccount {
  email: string;
  password: string;
  roles: string[];
}

/** A refused request whose answer is known: the HTTP status and a message for the caller. */
export class Refusal extends Error {
  constructor(
    readonly statusCode: 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** Checks what a sign-up may carry. Returns the email trimmed, with roles without duplicates. */
export function checkNewAccount({ email, password, roles }: NewAccount): { email: string; roles: Role[] } {
  const trimmed = email.trim();
  if (!EMAIL_PATTERN.test(trimmed)) {
    throw new Refusal(422, 'the email is not a valid email address');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Refusal(422, `the password has at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const unknown = roles.filter(role => !(ROLES as readonly string[]).includes(role));
  if (unknown.length > 0) {
    throw new Refusal(422, `unknown role: ${unknown.join(', ')}`);
  }
  const chosen = ROLES.filter(role => roles.includes(role));
  if (chosen.length === 0) {
    throw new Refusal(422, 'at least one role is needed');
  }
  return { email: trimmed, roles: chosen };
}

function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Compared against when an email has no account, so a refused login takes as long as a wrong password.
let decoyHash: Promise<string> | undefined;

/** The accounts the application keeps, in the database it was given. */
export class Accounts {
  constructor(private readonly database: DatabaseSync) {}

  async create(input: NewAccount): Promise<string> {
    const { email, roles } = checkNewAccount(input);
    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    try {
      this.database
        .prepare(
          'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(id, email, emailKey(email), passwordHash, JSON.stringify(roles), new Date().toISOString());
    } catch (error) {
      // Matched by shape, not `instanceof Error`: under Jest the database's errors come from another realm.
      const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : '';
      if (message.includes('UNIQUE constraint failed: accounts.email_key')) {
        throw new Refusal(409, 'an account with this email already exists');
      }
      throw error;
    }
    return id;
  }

  /** Returns a new token for the account with these credentials, or `undefined` when they are refused. */
  async login(email: string, password: string): Promise<string | undefined> {
    const row = this.database
      .prepare('SELECT id, password_hash FROM accounts WHERE email_key = ?')
      .get(emailKey(email)) as { id: string; password_hash: string } | undefined;
    decoyHash ??= hashPassword('decoy password');
    const valid = await verifyPassword(password, row ? row.password_hash : await decoyHash);
    if (!row || !valid) {
      return undefined;
    }
    const token = randomBytes(32).toString('base64url');
    this.database
      .prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)')
      .run(tokenHash(token), row.id, new Date().toISOString());
    return token;
  }

  /** The account a token was issued to, or `undefined` when the token proves nothing. */
  accountForToken(token: string): Account | undefined {
    const row = this.database
      .prepare(
        `SELECT accounts.id, accounts.email, accounts.roles
           FROM sessions JOIN accounts ON accounts.id = sessions.account_id
          WHERE sessions.token_hash = ?`,
      )
      .get(tokenHash(token)) as { id: string; email: string; roles: string } | undefined;
    if (!row) {
      return undefined;
    }
    return { id: row.id, email: row.email, roles: JSON.parse(row.roles) as Role[] };
  }
}
