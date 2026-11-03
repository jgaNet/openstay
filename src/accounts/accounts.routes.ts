import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { AccountStore, EmailTakenError, ROLES, Role } from './account-store';
import { accountOf } from './authentication';
import { hashPassword, verifyPassword } from './password';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** A hash nobody can log in with. Checking a login against it when the email is unknown keeps the two refusals alike in time. */
const UNUSABLE_HASH = hashPassword(randomUUID());

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Registers the account routes on `api`, which is already under the API prefix. */
export function registerAccountRoutes(api: FastifyInstance, store: AccountStore): void {
  api.post('/accounts', async (request, reply) => {
    const body = request.body;
    if (!isRecord(body)) {
      return reply.code(400).send({ error: 'the body must be a JSON object' });
    }
    const { email, password, roles } = body;
    if (typeof email !== 'string' || typeof password !== 'string') {
      return reply.code(400).send({ error: 'email and password must be strings' });
    }
    if (!Array.isArray(roles) || !roles.every(role => typeof role === 'string')) {
      return reply.code(400).send({ error: 'roles must be an array of strings' });
    }

    if (!EMAIL_PATTERN.test(email)) {
      return reply.code(422).send({ error: 'the email is not a valid email address' });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return reply.code(422).send({ error: `the password must have at least ${MIN_PASSWORD_LENGTH} characters` });
    }
    const roleNames = [...new Set(roles as string[])];
    if (roleNames.length === 0 || !roleNames.every(isRole)) {
      return reply.code(422).send({ error: `roles must be one or more of: ${ROLES.join(', ')}` });
    }

    try {
      const id = await store.create(email, await hashPassword(password), roleNames as Role[]);
      return reply.code(201).send({ id });
    } catch (error) {
      if (error instanceof EmailTakenError) {
        return reply.code(409).send({ error: error.message });
      }
      throw error;
    }
  });

  api.post('/accounts/login', async (request, reply) => {
    const body = request.body;
    if (!isRecord(body)) {
      return reply.code(400).send({ error: 'the body must be a JSON object' });
    }
    const { email, password } = body;
    if (typeof email !== 'string' || typeof password !== 'string') {
      return reply.code(400).send({ error: 'email and password must be strings' });
    }

    const account = await store.findByEmail(email);
    const passwordMatches = await verifyPassword(password, account?.passwordHash ?? (await UNUSABLE_HASH));
    if (!account || !passwordMatches) {
      return reply.code(401).send({ error: 'the email or the password is wrong' });
    }
    return reply.code(200).send({ token: await store.createSession(account.id) });
  });

  api.get('/accounts/me', async (request, reply) => {
    const account = await accountOf(store, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    return reply.code(200).send({ id: account.id, email: account.email, roles: account.roles });
  });

  // The signed-in account closes itself. Refused while it has a stay to come. Once closed, its token and its email stop
  // working.
  api.post('/accounts/me/close', async (request, reply) => {
    const account = await accountOf(store, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!(await store.close(account.id))) {
      return reply.code(409).send({ error: 'the account has a stay to come, so it cannot be closed' });
    }
    return reply.code(204).send();
  });
}
