import { v4 as uuid } from 'uuid';
import { decoyPasswordHash, hashPassword, issueToken, verifyPassword } from '../auth';
import { Database } from '../database';
import { conflict, notFound, unauthorized, unprocessable } from '../http';

export const ROLES = ['traveller', 'host'] as const;
export type Role = (typeof ROLES)[number];

export interface Account {
  id: string;
  email: string;
  roles: Role[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 8;

/** Emails are compared without regard to case or surrounding space. */
const emailKey = (email: string) => email.trim().toLowerCase();

export async function signUp(
  db: Database,
  input: { email: string; password: string; roles: string[] },
): Promise<string> {
  const email = input.email.trim();
  if (!EMAIL.test(email)) throw unprocessable('email does not look like an email');
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw unprocessable(`password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (input.roles.length === 0) throw unprocessable('at least one role is required');
  const unknown = input.roles.find(role => !(ROLES as readonly string[]).includes(role));
  if (unknown !== undefined) throw unprocessable(`unknown role: ${unknown}`);
  const roles = ROLES.filter(role => input.roles.includes(role));

  const passwordHash = await hashPassword(input.password);
  const id = uuid();
  try {
    db.prepare(
      'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, email, emailKey(email), passwordHash, JSON.stringify(roles), new Date().toISOString());
  } catch (error) {
    if (String((error as Error).message).includes('UNIQUE')) throw conflict('email already used by an account');
    throw error;
  }
  return id;
}

/** A token for the account with this email and password; one same refusal otherwise. */
export async function signIn(db: Database, input: { email: string; password: string }): Promise<string> {
  const row = db.prepare('SELECT id, password_hash FROM accounts WHERE email_key = ?').get(emailKey(input.email)) as
    { id: string; password_hash: string } | undefined;
  const valid = await verifyPassword(input.password, row?.password_hash ?? decoyPasswordHash);
  if (!row || !valid) throw unauthorized('wrong email or password');
  return issueToken(db, row.id);
}

export function findAccount(db: Database, id: string): Account {
  const row = db.prepare('SELECT id, email, roles FROM accounts WHERE id = ?').get(id) as
    { id: string; email: string; roles: string } | undefined;
  if (!row) throw notFound();
  return { id: row.id, email: row.email, roles: JSON.parse(row.roles) as Role[] };
}
