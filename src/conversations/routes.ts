import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Conversations, StartInput } from './conversations';

/** A message's text: 1 to 2,000 characters. */
const text = { type: 'string', minLength: 1, maxLength: 2000 } as const;

const startSchema = {
  type: 'object',
  required: ['listingId', 'text'],
  properties: { listingId: { type: 'string' }, text, bookingId: { type: 'string' } },
} as const;

const messageSchema = {
  type: 'object',
  required: ['text'],
  properties: { text },
} as const;

/**
 * The conversation routes. A signed-in account starts a conversation with the host of a listing it may write to, or writes in one it
 * is part of, and reads the conversations it may read: as traveller, host, manager or viewer. Anyone else gets a 404 for a conversation.
 * It marks a conversation it reads as read, lists them with their unread counts, and reads its total of unread messages.
 */
export async function conversationRoutes(
  app: FastifyInstance,
  { accounts, conversations }: { accounts: Accounts; conversations: Conversations },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Body: StartInput }>(
    '/conversations',
    { schema: { body: startSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { id, created } = await conversations.start(request.account!.id, request.body);
      // The conversation started now answers 201; a message written in the one that exists answers 200.
      return reply.code(created ? 201 : 200).send({ id });
    },
  );

  app.post<{ Params: { id: string }; Body: { text: string } }>(
    '/conversations/:id/messages',
    { schema: { body: messageSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await conversations.write(request.params.id, request.account!.id, request.body.text);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/conversations/:id/read',
    { preValidation: signedIn },
    async (request, reply) => {
      await conversations.markRead(request.params.id, request.account!.id);
      return reply.code(200).send({ id: request.params.id });
    },
  );

  app.get('/conversations/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await conversations.mine(request.account!.id));
  });

  app.get('/conversations/unread', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send({ total: await conversations.unreadTotal(request.account!.id) });
  });

  app.get<{ Params: { id: string } }>('/conversations/:id', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await conversations.get(request.params.id, request.account!.id));
  });
}
