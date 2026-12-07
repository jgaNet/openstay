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
    input: StartActingAsBodySchema as unknown as JsonSchema,
    // The session as the administrator reads it at once: no token, which the client does not use.
    output: {
      type: 'object',
      required: ['id', 'accountId', 'endsAt'],
      properties: { id: { type: 'string' }, accountId: { type: 'string' }, endsAt: { type: 'string' } },
    },
    command: input =>
      StartActingAsCommandEvent.set({ accountId: String(input.accountId), reason: String(input.reason) }),
    async run(input, context) {
      const result = await outcomeOf(this.command!(input), context);
      if (result.isFailure()) return result;
      const started = result.data as StartedActing;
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
