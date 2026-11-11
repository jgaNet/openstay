import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { MAX_SUPPORT_SUBJECT, MAX_SUPPORT_TEXT, SUPPORT_STATUSES, Support, SupportStatus } from './support';

const openSchema = {
  type: 'object',
  required: ['subject', 'text'],
  properties: {
    subject: { type: 'string', minLength: 1, maxLength: MAX_SUPPORT_SUBJECT },
    text: { type: 'string', minLength: 1, maxLength: MAX_SUPPORT_TEXT },
  },
} as const;

const messageSchema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: { type: 'string', minLength: 1, maxLength: MAX_SUPPORT_TEXT },
  },
} as const;

const statusQuerySchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: [...SUPPORT_STATUSES] },
  },
} as const;

/**
 * The support routes (request 74). Any signed-in account opens a ticket, writes in it and closes it; it reads its own tickets, and an
 * administrator reads and writes any. A ticket that is not visible to the caller is a 404. The administrator routes are refused (403)
 * to anyone else before their query or body is read. Anyone signed out is refused (401).
 */
export async function supportRoutes(
  app: FastifyInstance,
  { accounts, administrators, support }: { accounts: Accounts; administrators: Administrators; support: Support },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.post<{ Body: { subject: string; text: string } }>(
    '/support/tickets',
    { schema: { body: openSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await support.open(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string }; Body: { text: string } }>(
    '/support/tickets/:id/messages',
    { schema: { body: messageSchema }, preValidation: signedIn },
    async (request, reply) => {
      const isAdministrator = administrators.includes(request.account!);
      const id = await support.write(request.params.id, request.account!.id, isAdministrator, request.body.text);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/support/tickets/:id/close',
    { preValidation: signedIn },
    async (request, reply) => {
      const isAdministrator = administrators.includes(request.account!);
      await support.close(request.params.id, request.account!.id, isAdministrator);
      return reply.code(200).send({ id: request.params.id });
    },
  );

  // A static path wins over `:id`, so `mine` is never read as a ticket's id.
  app.get('/support/tickets/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await support.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>('/support/tickets/:id', { preValidation: signedIn }, async (request, reply) => {
    const isAdministrator = administrators.includes(request.account!);
    return reply.code(200).send(await support.get(request.params.id, request.account!.id, isAdministrator));
  });

  app.get<{ Querystring: { status?: SupportStatus } }>(
    '/admin/support/tickets',
    { schema: { querystring: statusQuerySchema }, preValidation: administrator },
    async (request, reply) => {
      return reply.code(200).send(await support.list(request.query.status));
    },
  );
}
