import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http';
import { hashPassword, verifyPassword } from './password';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

/** What a signed-in person may read about their own account. */
export interface Account {
  id: string;
  email: string;
  roles: Role[];
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

interface NewAccount {
  email: string;
  password: string;
  roles: Role[];
}

interface Credentials {
  email: string;
  password: string;
}

/** Emails are stored and compared in lower case, so their case never matters. */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (value === undefined) {
    throw new HttpError(400, `${field} is required`);
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `${field} must be a string`);
  }
  return value;
}

function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'the body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

/** Checks a request that creates an account. Missing or mistyped fields are `400`; a value not allowed is `422`. */
export function parseNewAccount(body: unknown): NewAccount {
  const fields = requireObject(body);
  const email = normalizeEmail(requireString(fields, 'email'));
  const password = requireString(fields, 'password');
  const rawRoles = fields.roles;
  if (rawRoles === undefined) {
    throw new HttpError(400, 'roles is required');
  }
  if (!Array.isArray(rawRoles) || rawRoles.some(role => typeof role !== 'string')) {
    throw new HttpError(400, 'roles must be an array of strings');
  }

  if (!EMAIL_SHAPE.test(email)) {
    throw new HttpError(422, 'email is not an email address');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(422, `password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const requested = new Set<string>(rawRoles as string[]);
  const unknown = [...requested].filter(role => !(ROLES as readonly string[]).includes(role));
  if (unknown.length > 0) {
    throw new HttpError(422, `unknown roles: ${unknown.join(', ')}`);
  }
  if (requested.size === 0) {
    throw new HttpError(422, 'at least one role is required');
  }
  // Roles are kept in one fixed order, whatever order or repetition they came in.
  const roles = ROLES.filter(role => requested.has(role));
  return { email, password, roles };
}

/** Checks a sign-in request. Any mistyped field is `400`; an unknown email is not a format error. */
export function parseCredentials(body: unknown): Credentials {
  const fields = requireObject(body);
  return {
    email: normalizeEmail(requireString(fields, 'email')),
    password: requireString(fields, 'password'),
  };
}

/** A token is only ever kept as its hash, so the database alone cannot sign anyone in. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const SQLITE_CONSTRAINT_UNIQUE = 2067;

/**
 * Whether an insert broke a unique column. Checked by SQLite's error code rather than `instanceof`,
 * because the driver's errors come from another realm when the application runs under a test runner.
 */
function isUniqueViolation(error: unknown): boolean {
  return (error as { errcode?: number } | null)?.errcode === SQLITE_CONSTRAINT_UNIQUE;
}

function now(): string {
  return new Date().toISOString();
}

interface AccountRow {
  id: string;
  email: string;
  roles: string;
}

function toAccount(row: AccountRow): Account {
  return { id: row.id, email: row.email, roles: JSON.parse(row.roles) as Role[] };
}

/** The accounts the application holds, and the tokens that sign people in to them. */
export class Accounts {
  constructor(private readonly database: DatabaseSync) {}

  /** Creates an account and returns its id. An email already in use is refused with `409`. */
  async create(body: unknown): Promise<string> {
    const { email, password, roles } = parseNewAccount(body);
    const passwordHash = await hashPassword(password);
    const id = randomUUID();
    try {
      this.database
        .prepare('INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, email, passwordHash, JSON.stringify(roles), now());
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, 'an account with this email already exists');
      }
      throw error;
    }
    return id;
  }

  /** Signs in and returns a new token, or `undefined` when the email or password is wrong. */
  async signIn({ email, password }: Credentials): Promise<string | undefined> {
    const row = this.database
      .prepare('SELECT id, password_hash FROM accounts WHERE email = ?')
      .get(normalizeEmail(email)) as { id: string; password_hash: string } | undefined;
    if (!row) {
      // Hash anyway, so an unknown email takes as long to refuse as a wrong password.
      await hashPassword(password);
      return undefined;
    }
    if (!(await verifyPassword(password, row.password_hash))) {
      return undefined;
    }
    const token = randomBytes(32).toString('base64url');
    this.database
      .prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)')
      .run(hashToken(token), row.id, now());
    return token;
  }

  /** The account a token signs in to, or `undefined` for a token that proves nothing. */
  findByToken(token: string): Account | undefined {
    const row = this.database
      .prepare(
        `SELECT a.id AS id, a.email AS email, a.roles AS roles
           FROM sessions s JOIN accounts a ON a.id = s.account_id
          WHERE s.token_hash = ?`,
      )
      .get(hashToken(token)) as AccountRow | undefined;
    return row ? toAccount(row) : undefined;
  }
}
