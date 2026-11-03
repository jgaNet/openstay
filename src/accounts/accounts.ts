import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Database, inWriteTransaction } from '../database';
import { releaseExpiredRequests } from '../bookings/expiry';
import { HttpError } from '../http';
import { requireObject, requireString } from '../fields';
import { hashPassword, verifyPassword } from './password';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

/** What a signed-in person may read about their own account. */
export interface Account {
  id: string;
  email: string;
  roles: Role[];
}

export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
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

/** PostgreSQL's code for a unique column that already holds the value. */
const UNIQUE_VIOLATION = '23505';

/**
 * Whether an insert broke a unique column. Checked by the error's code rather than `instanceof`,
 * because the driver's errors come from another realm when the application runs under a test runner.
 */
function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === UNIQUE_VIOLATION;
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
  constructor(private readonly database: Database) {}

  /** Creates an account and returns its id. An email already in use is refused with `409`. */
  async create(body: unknown): Promise<string> {
    const { email, password, roles } = parseNewAccount(body);
    const passwordHash = await hashPassword(password);
    const id = randomUUID();
    try {
      await this.database.run(
        'INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?)',
        [id, email, passwordHash, JSON.stringify(roles), now()],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, 'an account with this email already exists');
      }
      throw error;
    }
    return id;
  }

  /**
   * Signs in and returns a new token, or `undefined` when the email or password is wrong. A closed account has no email or
   * password any more, so it is refused the same way as an unknown email.
   */
  async signIn({ email, password }: Credentials): Promise<string | undefined> {
    const row = await this.database.get<{ id: string; password_hash: string }>(
      'SELECT id, password_hash FROM accounts WHERE email = ? AND closed_at IS NULL',
      [normalizeEmail(email)],
    );
    if (!row) {
      // Hash anyway, so an unknown email takes as long to refuse as a wrong password.
      await hashPassword(password);
      return undefined;
    }
    if (!(await verifyPassword(password, row.password_hash))) {
      return undefined;
    }
    const token = randomBytes(32).toString('base64url');
    await this.database.run('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)', [
      hashToken(token),
      row.id,
      now(),
    ]);
    return token;
  }

  /** The account a token signs in to, or `undefined` for a token that proves nothing, or one of a closed account. */
  async findByToken(token: string): Promise<Account | undefined> {
    const row = await this.database.get<AccountRow>(
      `SELECT a.id AS id, a.email AS email, a.roles AS roles
         FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.token_hash = ? AND a.closed_at IS NULL`,
      [hashToken(token)],
    );
    return row ? toAccount(row) : undefined;
  }

  /**
   * Closes the account `actor` signs in to. Its email and password go, so it can no longer sign in and its email is free for a
   * new account; its tokens end; its listings are archived; its holds, favourites and memberships of organisations go. Its
   * bookings, payments, refunds, payouts and receipts stay, and name it by its id.
   *
   * It is refused with `409` while it has a stay to come: a booking confirmed or requested, as traveller, whose check-out is
   * after today, or such a booking on a listing it hosts. A request whose time has run out is not such a booking. The check and
   * the closing are one transaction, under the write lock, so no booking is made between them.
   */
  async close(actor: Account): Promise<void> {
    await inWriteTransaction(this.database, async () => {
      await releaseExpiredRequests(this.database);
      const today = new Date().toISOString().slice(0, 10);
      const stayToCome = await this.database.get(
        `SELECT 1 FROM bookings
          WHERE status IN ('requested', 'confirmed') AND check_out > ? AND (traveller_id = ? OR host_id = ?)
          LIMIT 1`,
        [today, actor.id, actor.id],
      );
      if (stayToCome !== undefined) {
        throw new HttpError(409, 'cannot close the account: it has a stay to come');
      }

      await this.database.run('DELETE FROM sessions WHERE account_id = ?', [actor.id]);
      await this.database.run('UPDATE listings SET status = ? WHERE host_id = ? AND status <> ?', [
        'archived',
        actor.id,
        'archived',
      ]);
      // A hold's nights go before the hold, which they refer to.
      await this.database.run('DELETE FROM held_nights WHERE hold_id IN (SELECT id FROM holds WHERE account_id = ?)', [
        actor.id,
      ]);
      await this.database.run('DELETE FROM holds WHERE account_id = ?', [actor.id]);
      await this.database.run('DELETE FROM favourites WHERE account_id = ?', [actor.id]);
      // A closed account cannot act for an organisation, and a member without an email would have nothing to show.
      await this.database.run('DELETE FROM organisation_members WHERE account_id = ?', [actor.id]);
      await this.database.run('UPDATE accounts SET email = NULL, password_hash = NULL, closed_at = ? WHERE id = ?', [
        now(),
        actor.id,
      ]);
    });
  }
}
