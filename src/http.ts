import { FastifyRequest } from 'fastify';
import { Database, one } from './db';

/** A refusal: the status it answers, and a name the client can act on. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** The body is not the shape the request expects: a field missing, or of the wrong type. */
export const badShape = (field: string) => new Refused(400, `${field}: missing or of the wrong type`);
/** A value the rules do not allow, or a state that does not allow the change. */
export const notAllowed = (code: string) => new Refused(409, code);
export const notFound = () => new Refused(404, 'not-found');
export const forbidden = (code = 'forbidden') => new Refused(403, code);
export const unauthenticated = () => new Refused(401, 'unauthenticated');

export type Body = Record<string, unknown>;

export function bodyOf(request: FastifyRequest): Body {
  const body = request.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badShape('body');
  return body as Body;
}

export function string(body: Body, field: string): string {
  const value = body[field];
  if (typeof value !== 'string') throw badShape(field);
  return value;
}

export function integer(body: Body, field: string): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isInteger(value)) throw badShape(field);
  return value;
}

export function boolean(body: Body, field: string): boolean {
  const value = body[field];
  if (typeof value !== 'boolean') throw badShape(field);
  return value;
}

/** A number, whole or not. */
export function decimal(body: Body, field: string): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) throw badShape(field);
  return value;
}

export function strings(body: Body, field: string): string[] {
  const value = body[field];
  if (!Array.isArray(value) || value.some(each => typeof each !== 'string')) throw badShape(field);
  return value as string[];
}

export interface Caller {
  id: string;
  email: string;
  roles: string[];
}

async function callerOf(db: Database, request: FastifyRequest): Promise<Caller | undefined | 'invalid'> {
  const header = request.headers.authorization;
  if (!header) return undefined;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return 'invalid';
  const row = await one(
    db,
    'SELECT a.id, a.email, a.roles FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = ?',
    match[1],
  );
  if (!row) return 'invalid';
  return { id: String(row.id), email: String(row.email), roles: JSON.parse(String(row.roles)) as string[] };
}

/** The signed-in caller, or a 401. */
export async function signedIn(db: Database, request: FastifyRequest): Promise<Caller> {
  const caller = await callerOf(db, request);
  if (!caller || caller === 'invalid') throw unauthenticated();
  return caller;
}

/** The caller when a valid token came, anyone otherwise (a read anyone may make). */
export async function maybeSignedIn(db: Database, request: FastifyRequest): Promise<Caller | undefined> {
  const caller = await callerOf(db, request);
  return caller === 'invalid' ? undefined : caller;
}
