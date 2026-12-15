import { Result } from '@Architecture/Domain';

import { StartActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandEvent';
import { StartedActing } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandHandler';
import { EndActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandEvent';
import { GetActingSessionQueryHandler } from '@Contexts/Accounts/Application/Queries/GetActingSession/GetActingSessionQueryHandler';
import { FindAccountByEmailQueryHandler } from '@Contexts/Accounts/Application/Queries/FindAccountByEmail/FindAccountByEmailQueryHandler';
import {
  EndActingAsResSchema,
  FindAccountByEmailQuerySchema,
  FindAccountByEmailResSchema,
  GetActingSessionResSchema,
  StartActingAsBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/acting.routes.schema';

import { answer, Operation, outcomeOf, type Answers, type JsonSchema } from './table';

/**
 * An administrator acting as an account through their assistant (ADR 125): the account found by its email, a session started and
 * stopped, and the open one read. No token is answered here: over MCP the client keeps the token it signed in with, and the
 * transport runs the administrator's other calls as the account while the session is open; stopping it and reading it run as the
 * administrator. The handlers decide who is an administrator.
 */
export const actingOperations: Operation[] = [
  {
    name: 'FindAccountByEmail',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: FindAccountByEmailQuerySchema as unknown as JsonSchema,
    output: answer(FindAccountByEmailResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Accounts')
        .getQuery(FindAccountByEmailQueryHandler)
        .handle({ email: String(input.email) }, context);
    },
  },
  {
    name: 'StartActingAs',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: false,
    // Over MCP it runs on the administrator's approval (ADR 158): the account found answers the digest it is asked with. It is
    // about the administrator's own session, so it runs as the administrator, as stopping and reading it do.
    approvable: true,
    asAdministrator: true,
    input: {
      ...(StartActingAsBodySchema as unknown as JsonSchema),
      properties: {
        ...(StartActingAsBodySchema as unknown as { properties: Record<string, unknown> }).properties,
        approvalId: {
          type: 'string',
          description: 'The administrator’s approval to act as this account for this reason, from request_approval',
        },
      },
    },
    // The session as the administrator reads it at once: no token, which the client does not use.
    output: {
      type: 'object',
      required: ['id', 'accountId', 'endsAt'],
      properties: { id: { type: 'string' }, accountId: { type: 'string' }, endsAt: { type: 'string' } },
    },
    command: input =>
      StartActingAsCommandEvent.set({
        accountId: String(input.accountId),
        reason: String(input.reason),
        ...(typeof input.approvalId === 'string' ? { approvalId: input.approvalId } : {}),
      }),
    async run(input, context, application) {
      const result = await outcomeOf(this.command!(input), context);
      if (result.isFailure()) return result;
      return this.answer!(input, result.data, context, application);
    },
    // What the session started on the approval answered, as the tool answers it: no token, no epoch.
    async answer(_input, result) {
      const started = result as StartedActing;
      return Result.ok({ id: started.id, accountId: started.accountId, endsAt: started.endsAt });
    },
  },
  {
    name: 'EndActingAs',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: false,
    asAdministrator: true,
    input: { type: 'object', properties: {} },
    output: answer(EndActingAsResSchema as unknown as Answers),
    command: () => EndActingAsCommandEvent.set({ sessionId: '' }),
    // The session ended is the administrator's open one: the client names none, it reads it first, as the administrator.
    async run(_input, context, application) {
      const open = await application.getModule('Accounts').getQuery(GetActingSessionQueryHandler).handle({}, context);
      if (open.isFailure()) return open;
      return outcomeOf(EndActingAsCommandEvent.set({ sessionId: open.data.id }), context);
    },
  },
  {
    name: 'GetActingSession',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    asAdministrator: true,
    input: { type: 'object', properties: {} },
    output: answer(GetActingSessionResSchema as unknown as Answers),
    async run(_input, context, application) {
      return application.getModule('Accounts').getQuery(GetActingSessionQueryHandler).handle({}, context);
    },
  },
];
