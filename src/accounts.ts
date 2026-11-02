import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { FastifyInstance } from 'fastify';
import { Database, one, run, transaction } from './db';
import { bodyOf, notAllowed, signedIn, string, strings } from './http';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const ROLES = ['traveller', 'host'];

async function hash(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`;
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  const derived = await derive(password, Buffer.from(salt, 'hex'), 32);
  return timingSafeEqual(derived, Buffer.from(key, 'hex'));
}

/** A hash to compare against when no account has the email, so both refusals take as long. */
const nobody = hash('nobody-has-this-password');

export function accountRoutes(app: FastifyInstance, db: Database) {
  app.post('/accounts', async (request, reply) => {
    const body = bodyOf(request);
    const email = string(body, 'email');
    const password = string(body, 'password');
    const roles = strings(body, 'roles');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw notAllowed('invalid-email');
    if ([...password].length < 8) throw notAllowed('password-too-short');
    if (roles.length === 0) throw notAllowed('no-role');
    if (roles.some(role => !ROLES.includes(role))) throw notAllowed('unknown-role');
    const passwordHash = await hash(password);
    const id = randomUUID();
    await transaction(db, async () => {
      if (await one(db, 'SELECT id FROM accounts WHERE email_key = ?', email.toLowerCase()))
        throw notAllowed('email-already-used');
      await run(
        db,
        'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        email,
        email.toLowerCase(),
        passwordHash,
        JSON.stringify([...new Set(roles)]),
        Date.now(),
      );
    });
    return reply.code(201).send({ id });
  });

  app.post('/accounts/login', async (request, reply) => {
    const body = bodyOf(request);
    const email = string(body, 'email');
    const password = string(body, 'password');
    const row = await one(db, 'SELECT id, password_hash FROM accounts WHERE email_key = ?', email.toLowerCase());
    const valid = await matches(password, row ? String(row.password_hash) : await nobody);
    if (!row || !valid) return reply.code(401).send({ error: 'invalid-credentials' });
    const token = randomBytes(32).toString('base64url');
    await transaction(db, () =>
      run(
        db,
        'INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)',
        token,
        String(row.id),
        Date.now(),
      ),
    );
    return { token };
  });

  app.get('/accounts/me', async request => {
    const caller = await signedIn(db, request);
    return { id: caller.id, email: caller.email, roles: caller.roles };
  });
}
