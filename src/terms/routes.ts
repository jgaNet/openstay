import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors, Refusal } from '../errors';
import { Terms } from './terms';

const publishSchema = {
  type: 'object',
  required: ['version', 'text'],
  properties: { version: { type: 'string' }, text: { type: 'string' } },
} as const;

const acceptSchema = {
  type: 'object',
  required: ['version'],
  properties: { version: { type: 'string' } },
} as const;

/**
 * The terms routes (request 98). Anyone reads the current version, or a version by its name, signed in or not: the current one is
 * `404` while none is published. Only a signed-in administrator publishes a version: anyone signed out is refused (401), and anyone
 * else (403) before the body is read. A signed-in account accepts the current version.
 */
export async function termsRoutes(
  app: FastifyInstance,
  { accounts, administrators, terms }: { accounts: Accounts; administrators: Administrators; terms: Terms },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.post<{ Body: { version: string; text: string } }>(
    '/admin/terms',
    { schema: { body: publishSchema }, preValidation: administrator },
    async (request, reply) => {
      const published = await terms.publish(request.account!.id, request.body.version, request.body.text);
      return reply.code(201).send(published);
    },
  );

  app.get('/terms', async (_request, reply) => {
    const current = await terms.current();
    if (current === undefined) {
      throw new Refusal(404, 'no version of the terms is published yet');
    }
    return reply.code(200).send(current);
  });

  app.get<{ Params: { version: string } }>('/terms/:version', async (request, reply) => {
    const found = await terms.get(request.params.version);
    if (found === undefined) {
      throw new Refusal(404, 'there is no such version of the terms');
    }
    return reply.code(200).send(found);
  });

  app.post<{ Body: { version: string } }>(
    '/accounts/me/terms/accept',
    { schema: { body: acceptSchema }, preValidation: signedIn },
    async (request, reply) => {
      const accepted = await terms.accept(request.account!.id, request.body.version);
      return reply.code(200).send({ termsAccepted: accepted });
    },
  );
}
