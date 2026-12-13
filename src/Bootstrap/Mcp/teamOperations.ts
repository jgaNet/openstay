import { IResult, Result } from '@Architecture/Domain';
import { awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { MessageAccountsCommandEvent } from '@Contexts/Messaging/Application/Commands/MessageAccounts/MessageAccountsCommandEvent';
import { WriteToTeamCommandEvent } from '@Contexts/Messaging/Application/Commands/WriteToTeam/WriteToTeamCommandEvent';
import { CountAudienceQueryHandler } from '@Contexts/Messaging/Application/Queries/CountAudience/CountAudienceQueryHandler';
import { GetMyTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyTeamConversation/GetMyTeamConversationQueryHandler';
import { GetTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversation/GetTeamConversationQueryHandler';
import { GetTeamConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversations/GetTeamConversationsQueryHandler';
import {
  CountAudienceResSchema,
  GetMyTeamConversationResSchema,
  GetTeamConversationResSchema,
  GetTeamConversationsResSchema,
  MessageAccountsBodySchema,
  WriteToTeamBodySchema,
} from '@Contexts/Messaging/Presentation/API/REST/Routes/team.routes.schema';

import { answer, Operation, PendingOperation, str, type Answers, type JsonSchema } from './table';

type Input = Record<string, unknown>;

/** Publishes the command and waits for it, as the route's `awaitCommand` does: its result, or its refusal by name. */
async function decided(
  command: Operation['command'],
  input: Input,
  context: ExecutionContext,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(command!(input), context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
    return Result.fail(new PendingOperation(operation.id));
  return Result.ok(operation.result.data);
}

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** What a message to accounts answers once sent: the broadcast, how many accounts it reached, and the conversation of a lone one. */
const SentSchema: JsonSchema = {
  type: 'object',
  required: ['broadcastId', 'recipients'],
  properties: {
    broadcastId: { type: 'string' },
    recipients: { type: 'integer', description: 'The accounts the message reached' },
    conversationId: { type: 'string', description: 'The conversation with the team, when one account was written to' },
  },
};

/**
 * The conversations with the Port Ouvert team over MCP (ADR 133): for an administrator, the audience a message would reach, the
 * conversations with the team and one of them, and a message to accounts on their approval, bound to the digest the count answers;
 * for any account, its own conversation with the team and its answer in it. The handlers decide who is an administrator.
 */
export const teamOperations: Operation[] = [
  {
    name: 'CountAudience',
    kind: 'query',
    context: 'Messaging',
    anonymous: false,
    idempotent: true,
    input: {
      type: 'object',
      required: ['kind'],
      properties: {
        kind: { type: 'string', description: 'accounts, hosts, travellers or everyone' },
        accountIds: { type: 'array', items: { type: 'string' }, description: 'The chosen accounts, for kind accounts' },
        text: { type: 'string', description: 'The message, for the digest an approval binds' },
      },
    },
    output: answer(CountAudienceResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Messaging')
        .getQuery(CountAudienceQueryHandler)
        .handle({ kind: String(input.kind), accountIds: ids(input.accountIds), text: str(input.text) }, context);
    },
  },
  {
    name: 'GetTeamConversations',
    kind: 'query',
    context: 'Messaging',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetTeamConversationsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Messaging')
        .getQuery(GetTeamConversationsQueryHandler)
        .handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetTeamConversation',
    kind: 'query',
    context: 'Messaging',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['conversationId'], properties: { conversationId: { type: 'string' } } },
    output: answer(GetTeamConversationResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Messaging')
        .getQuery(GetTeamConversationQueryHandler)
        .handle({ id: String(input.conversationId) }, context);
    },
  },
  {
    name: 'MessageAccounts',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: MessageAccountsBodySchema as unknown as JsonSchema,
    output: SentSchema,
    command: input => {
      const audience = (input.audience ?? {}) as Input;
      return MessageAccountsCommandEvent.set({
        audience: { kind: String(audience.kind), accountIds: ids(audience.accountIds) },
        text: String(input.text),
        approvalId: str(input.approvalId),
      });
    },
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'GetMyTeamConversation',
    kind: 'query',
    context: 'Messaging',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetMyTeamConversationResSchema as unknown as Answers),
    async run(_input, context, application) {
      return application.getModule('Messaging').getQuery(GetMyTeamConversationQueryHandler).handle({}, context);
    },
  },
  {
    name: 'WriteToTeam',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    input: WriteToTeamBodySchema as unknown as JsonSchema,
    output: {
      type: 'object',
      required: ['conversationId'],
      properties: { conversationId: { type: 'string' } },
    },
    command: input => WriteToTeamCommandEvent.set({ text: String(input.text) }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
  },
];
