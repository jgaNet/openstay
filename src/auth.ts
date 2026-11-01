import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { FastifyRequest } from 'fastify';
import { Database } from './database';
import { unauthorized } from './http';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** A hash kept for passwords of emails no account has, so refusing them takes as long. */
export const decoyPasswordHash = await hashPassword(randomBytes(16).toString('hex'));

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Opens a session for the account and returns its token; only the token's hash is kept. */
export function issueToken(db: Database, accountId: string): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    accountId,
    new Date().toISOString(),
  );
  return token;
}

/** The id of the account the request's bearer token belongs to, or undefined. */
export function accountIdOf(db: Database, request: FastifyRequest): string | undefined {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '');
  if (!match) return undefined;
  const row = db.prepare('SELECT account_id FROM sessions WHERE token_hash = ?').get(hashToken(match[1])) as
    { account_id: string } | undefined;
  return row?.account_id;
}

/** The id of the signed-in account, or a 401. */
export function requireAccountId(db: Database, request: FastifyRequest): string {
  const id = accountIdOf(db, request);
  if (!id) throw unauthorized();
  return id;
}
