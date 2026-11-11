import { clockIso } from '../clock';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { checkLanguage } from '../listings/languages';
import { hashPassword, verifyPassword } from './passwords';
import { acceptSecondProof, SecondProof } from './two-factor';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

/** The language an account reads its notices in until it sets another (request 86). */
export const DEFAULT_ACCOUNT_LANGUAGE = 'en';

export interface Account {
  id: string;
  email: string;
  roles: Role[];
  /** Whether the account's email is verified (request 76). */
  emailVerified: boolean;
  /** Whether the account's two-factor sign-in is on (request 77). */
  twoFactor: boolean;
  /** The language the account reads its notices in, a tag in the form listings keep (request 86). */
  language: string;
}

/**
 * What a sign-in came to: a token; `{ twoFactorRequired }` when the password is right but the second proof is missing or wrong (request 77);
 * or `undefined` when the password is refused.
 */
export type SignIn = { token: string } | { twoFactorRequired: true } | undefined;

export interface NewAccount {
  email: string;
  password: string;
  roles: string[];
  /** The language of the account's notices, as a tag (request 86). Left out: `en`. */
  language?: string;
}

/** PostgreSQL's code for a row that breaks a unique constraint. */
export const UNIQUE_VIOLATION = '23505';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** Checks an email address: it must look like one. Returns it trimmed. */
export function checkEmail(email: string): string {
  const trimmed = email.trim();
  if (!EMAIL_PATTERN.test(trimmed)) {
    throw new Refusal(422, 'the email is not a valid email address');
  }
  return trimmed;
}

/** Checks what a sign-up may carry. Returns the email trimmed, with roles without duplicates, and the language (`en` when none). */
export function checkNewAccount({ email, password, roles, language }: NewAccount): {
  email: string;
  roles: Role[];
  language: string;
} {
  const trimmed = checkEmail(email);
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
  return {
    email: trimmed,
    roles: chosen,
    language: language === undefined ? DEFAULT_ACCOUNT_LANGUAGE : checkLanguage(language),
  };
}

/** The form an email is looked up in: trimmed and in lower case, so an account is found whatever the case. */
export function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Compared against when an email has no account, so a refused login takes as long as a wrong password.
let decoyHash: Promise<string> | undefined;

/** The accounts the application keeps, in the database it was given. */
export class Accounts {
  constructor(private readonly database: Database) {}

  async create(input: NewAccount): Promise<string> {
    const { email, roles, language } = checkNewAccount(input);
    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    try {
      await this.database
        .prepare(
          'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at, language) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, email, emailKey(email), passwordHash, JSON.stringify(roles), clockIso(), language);
    } catch (error) {
      // Matched by shape, not `instanceof Error`: under Jest the database's errors come from another realm.
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
      if (code === UNIQUE_VIOLATION) {
        throw new Refusal(409, 'an account with this email already exists');
      }
      throw error;
    }
    return id;
  }

  /**
   * Signs in with these credentials. The password is checked first: a wrong one is refused (`undefined`) whatever else is given. An
   * account with two-factor sign-in on also needs a valid second proof, a code or an unused recovery code (request 77); without one
   * the answer is `{ twoFactorRequired: true }`. The proof is checked and spent in the same transaction that makes the token, so
   * one proof gives one token, whichever server it is sent to.
   */
  async login(email: string, password: string, proof: SecondProof = {}): Promise<SignIn> {
    const row = (await this.database
      .prepare(
        'SELECT id, password_hash FROM accounts WHERE email_key = ? AND closed_at IS NULL AND suspended_at IS NULL',
      )
      .get(emailKey(email))) as { id: string; password_hash: string } | undefined;
    decoyHash ??= hashPassword('decoy password');
    const valid = await verifyPassword(password, row ? row.password_hash : await decoyHash);
    if (!row || !valid) {
      return undefined;
    }
    return inTransaction(this.database, async (): Promise<SignIn> => {
      const enabled = await this.database
        .prepare('SELECT two_factor_enabled_at FROM accounts WHERE id = ?')
        .get<{ two_factor_enabled_at: string | null }>(row.id);
      const twoFactorOn = enabled !== undefined && enabled.two_factor_enabled_at !== null;
      if (twoFactorOn && !(await acceptSecondProof(this.database, row.id, proof))) {
        return { twoFactorRequired: true };
      }
      const token = randomBytes(32).toString('base64url');
      await this.database
        .prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)')
        .run(tokenHash(token), row.id, clockIso());
      return { token };
    });
  }

  /** The account a token was issued to, or `undefined` when the token proves nothing. */
  async accountForToken(token: string): Promise<Account | undefined> {
    const row = (await this.database
      .prepare(
        `SELECT accounts.id, accounts.email, accounts.roles, accounts.email_verified_at, accounts.two_factor_enabled_at,
                accounts.language
           FROM sessions JOIN accounts ON accounts.id = sessions.account_id
          WHERE sessions.token_hash = ? AND accounts.closed_at IS NULL AND accounts.suspended_at IS NULL`,
      )
      .get(tokenHash(token))) as
      | {
          id: string;
          email: string;
          roles: string;
          email_verified_at: string | null;
          two_factor_enabled_at: string | null;
          language: string;
        }
      | undefined;
    if (!row) {
      return undefined;
    }
    return {
      id: row.id,
      email: row.email,
      roles: JSON.parse(row.roles) as Role[],
      emailVerified: row.email_verified_at !== null,
      twoFactor: row.two_factor_enabled_at !== null,
      language: row.language,
    };
  }

  /**
   * Sets the language `accountId` reads its notices in (request 86), and answers it in the form listings keep. Refused (422) when
   * the language is not a tag (see `checkLanguage`); a refused change changes nothing.
   */
  async setLanguage(accountId: string, input: unknown): Promise<string> {
    const language = checkLanguage(input);
    await this.database.prepare('UPDATE accounts SET language = ? WHERE id = ?').run(language, accountId);
    return language;
  }
}
