import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { StatementController } from '@Contexts/Payments/Presentation/API/REST/Controllers/StatementController';
import {
  StatementQuerySchema,
  StatementResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/statement.routes.schema';

/** The statement of the money of the signed-in host's bookings over a range of days. */
export const statementRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new StatementController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/statement',
    { schema: { tags: ['payments'], querystring: StatementQuerySchema, response: { 200: StatementResSchema } } },
    controller.show.bind(controller),
  );

  done();
};
