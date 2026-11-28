import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyStatementController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyStatementController';
import {
  GetMyStatementQuerySchema,
  GetMyStatementResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/statement.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): a host reads the statement of their own money (ADR 39). */
export const statementRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const statement = new FastifyStatementController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/statement',
    {
      schema: {
        tags: ['payments'],
        querystring: GetMyStatementQuerySchema,
        response: GetMyStatementResSchema,
      },
    },
    statement.readStatement.bind(statement),
  );

  done();
};
