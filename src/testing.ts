import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Application, createApplication } from './app';
import { addDays, today } from './dates';

export type Json = Record<string, unknown>;

/** A date `days` from today. */
export const day = (days: number) => addDays(today(), days);

/** The PostgreSQL server the specs create their databases on. */
const SERVER = process.env.OPENSTAY_POSTGRES ?? 'postgresql://postgres@127.0.0.1:55432';

async function onServer(sql: string) {
  const client = new pg.Client({ connectionString: `${SERVER}/postgres` });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** A database of its own, empty, and a way to drop it. */
export async function freshDatabase() {
  const name = `openstay_spec_${randomUUID().replace(/-/g, '')}`;
  await onServer(`CREATE DATABASE ${name}`);
  return { url: `${SERVER}/${name}`, drop: () => onServer(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) };
}

/** An application on a database of its own, and a client for its API, for the specs. */
export async function testApplication(options: Parameters<typeof createApplication>[0] = {}) {
  const database = await freshDatabase();
  const app: Application = await createApplication({ databaseUrl: database.url, ...options });
  await app.start(0);
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const response = await fetch(`${app.address}/v1${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : undefined) as Json };
  };
  /** A read that answers a list. */
  const list = async (path: string, token?: string) => (await call('GET', path, token)).body as unknown as Json[];
  let accounts = 0;
  const account = async (roles: string[] = ['traveller']) => {
    const email = `account${++accounts}@test.example`;
    const { body } = await call('POST', '/accounts', undefined, { email, password: 'password1', roles });
    const login = await call('POST', '/accounts/login', undefined, { email, password: 'password1' });
    return { id: String(body.id), email, token: String(login.body.token) };
  };
  const listing = async (token: string, fields: Record<string, unknown> = {}, publish = true) => {
    const { body } = await call('POST', '/listings', token, {
      title: 'Loft',
      city: 'Lyon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
      ...fields,
    });
    if (publish) await call('POST', `/listings/${body.id}/publish`, token);
    return String(body.id);
  };
  const quote = async (token: string, listingId: string, checkIn: string, checkOut: string, guests = 1) =>
    call('POST', '/quotes', token, { listingId, checkIn, checkOut, guests });
  const book = async (token: string, listingId: string, checkIn: string, checkOut: string, guests = 1) => {
    const quoted = await quote(token, listingId, checkIn, checkOut, guests);
    return call('POST', '/bookings', token, { quoteId: quoted.body.id });
  };
  return {
    app,
    call,
    list,
    account,
    listing,
    quote,
    book,
    stop: async () => {
      await app.stop();
      await database.drop();
    },
  };
}

export type TestApplication = Awaited<ReturnType<typeof testApplication>>;
