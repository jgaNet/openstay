import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import { FastifyActingController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyActingController';
import {
  ActingSessionParamsSchema,
  EndActingAsResSchema,
  FindAccountByEmailQuerySchema,
  FindAccountByEmailResSchema,
  GetActingSessionResSchema,
  StartActingAsBodySchema,
  StartActingAsResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/acting.routes.schema';

/** An administrator acting as an account (ADR 125), mounted from the root with full paths, as the other account routes are. */
export const actingRoutes = function (
  fastify: FastifyInstance,
  { accountsModule, tokens }: { accountsModule: Module; tokens: ITokens },
  done: () => void,
) {
  const controller = new FastifyActingController({ module: accountsModule, tokens });

  fastify.get(
    '/admin/accounts',
    {
      schema: { tags: ['accounts'], querystring: FindAccountByEmailQuerySchema, response: FindAccountByEmailResSchema },
    },
    controller.findAccountByEmail.bind(controller),
  );

  fastify.post(
    '/admin/acting',
    { schema: { tags: ['accounts'], body: StartActingAsBodySchema, response: StartActingAsResSchema } },
    controller.startActingAs.bind(controller),
  );

  fastify.get(
    '/admin/acting/current',
    { schema: { tags: ['accounts'], response: GetActingSessionResSchema } },
    controller.getActingSession.bind(controller),
  );

  fastify.post(
    '/admin/acting/:id/end',
    { schema: { tags: ['accounts'], params: ActingSessionParamsSchema, response: EndActingAsResSchema } },
    controller.endActingAs.bind(controller),
  );

  done();
};
