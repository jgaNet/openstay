import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { answerErrors } from '../errors';
import { Account, Accounts, NewAccount, Role } from './accounts';
import { Administrators } from './administrators';
import { AccountClosings } from './closing';
import type { Terms } from '../terms/terms';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in account, set by `requireAccount` (or `optionalAccount`) on the routes that use one. */
    account?: Account;
  }
}

const BEARER = /^Bearer\s+(\S+)\s*$/i;

async function accountOf(request: FastifyRequest, accounts: Accounts): Promise<Account | undefined> {
  const match = BEARER.exec(request.headers.authorization ?? '');
  return match ? await accounts.accountForToken(match[1]) : undefined;
}

/** Lets a request through only when it carries a token that proves an account; otherwise answers `401`. */
export function requireAccount(accounts: Accounts) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const account = await accountOf(request, accounts);
    if (!account) {
      return reply.code(401).send({ message: 'sign in first' });
    }
    request.account = account;
  };
}

/** Sets `request.account` when the token proves an account, and lets the request through either way. */
export function optionalAccount(accounts: Accounts) {
  return async (request: FastifyRequest) => {
    request.account = await accountOf(request, accounts);
  };
}

/** Lets a request through only when the signed-in account has the role; otherwise answers `403`. Put after `requireAccount`. */
export function requireRole(role: Role) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.account?.roles.includes(role)) {
      return reply.code(403).send({ message: `only a ${role} can do this` });
    }
  };
}

/** Lets a request through only when the signed-in account is an administrator; otherwise answers `403`. Put after `requireAccount`. */
export function requireAdministrator(administrators: Administrators) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.account || !administrators.includes(request.account)) {
      return reply.code(403).send({ message: 'only an administrator can do this' });
    }
  };
}

const credentials = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    code: { type: 'string' },
    recoveryCode: { type: 'string' },
  },
} as const;

/** The account routes: sign-up, sign-in, reading and closing one's own account. */
export async function accountRoutes(
  app: FastifyInstance,
  { accounts, closings, terms }: { accounts: Accounts; closings: AccountClosings; terms: Terms },
) {
  app.setErrorHandler(answerErrors);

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

  app.post<{ Body: { email: string; password: string; code?: string; recoveryCode?: string } }>(
    '/accounts/login',
    { schema: { body: credentials } },
    async (request, reply) => {
      const { email, password, code, recoveryCode } = request.body;
      const result = await accounts.login(email, password, { code, recoveryCode });
      if (result === undefined) {
        return reply.code(401).send({ message: 'the email or the password is wrong' });
      }
      if ('twoFactorRequired' in result) {
        return reply.code(401).send({ twoFactorRequired: true });
      }
      return reply.code(200).send({ token: result.token });
    },
  );

  // `termsAccepted` is the version of the terms the account accepted last, or null (request 98).
  app.get('/accounts/me', { preHandler: requireAccount(accounts) }, async (request, reply) => {
    const { id, email, roles, emailVerified, twoFactor, language } = request.account!;
    const termsAccepted = await terms.acceptedBy(id);
    return reply.code(200).send({ id, email, roles, emailVerified, twoFactor, language, termsAccepted });
  });

  // The language the account reads its notices in (request 86). Only the account itself sets it; a language that is not a tag is refused (422).
  app.put<{ Body: { language?: unknown } }>(
    '/accounts/me/language',
    { schema: { body: { type: 'object' } }, preValidation: requireAccount(accounts) },
    async (request, reply) => {
      const language = await accounts.setLanguage(request.account!.id, request.body?.language);
      return reply.code(200).send({ language });
    },
  );

  // Closing ends the account's sign-ins: its token proves nothing from now on, and its email is free for a new account.
  app.post('/accounts/me/close', { preValidation: requireAccount(accounts) }, async (request, reply) => {
    const { id } = request.account!;
    await closings.close(id);
    return reply.code(200).send({ id });
  });
}
