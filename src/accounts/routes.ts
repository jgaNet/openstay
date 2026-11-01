import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Account, Accounts, NewAccount, Refusal } from './accounts';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in account, set by `requireAccount` on the routes that need one. */
    account?: Account;
  }
}

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/** Lets a request through only when it carries a token that proves an account; otherwise answers `401`. */
export function requireAccount(accounts: Accounts) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const match = BEARER.exec(request.headers.authorization ?? '');
    const account = match ? accounts.accountForToken(match[1]) : undefined;
    if (!account) {
      return reply.code(401).send({ message: 'sign in first' });
    }
    request.account = account;
  };
}

const credentials = {
  type: 'object',
  required: ['email', 'password'],
  properties: { email: { type: 'string' }, password: { type: 'string' } },
} as const;

/** The account routes: sign-up, sign-in, and reading one's own account. */
export async function accountRoutes(app: FastifyInstance, { accounts }: { accounts: Accounts }) {
  app.setErrorHandler((error: FastifyError | Refusal, _request, reply) => {
    if (error instanceof Refusal) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    // Fastify's own errors carry their status: a body missing a field is a 400.
    const statusCode = (error as FastifyError).statusCode ?? 500;
    if (statusCode >= 500) {
      app.log.error(error);
      return reply.code(500).send({ message: 'something went wrong' });
    }
    return reply.code(statusCode).send({ message: error.message });
  });

  app.post<{ Body: NewAccount }>(
    '/accounts',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'roles'],
          properties: {
            email: { type: 'string' },
            password: { type: 'string' },
            roles: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
    async (request, reply) => {
      const id = await accounts.create(request.body);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    '/accounts/login',
    { schema: { body: credentials } },
    async (request, reply) => {
      const token = await accounts.login(request.body.email, request.body.password);
      if (token === undefined) {
        return reply.code(401).send({ message: 'the email or the password is wrong' });
      }
      return reply.code(200).send({ token });
    },
  );

  app.get('/accounts/me', { preHandler: requireAccount(accounts) }, async (request, reply) => {
    const { id, email, roles } = request.account!;
    return reply.code(200).send({ id, email, roles });
  });
}
