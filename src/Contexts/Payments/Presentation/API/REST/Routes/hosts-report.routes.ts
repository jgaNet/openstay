import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHostsReportController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyHostsReportController';
import {
  HostsReportQuerySchema,
  HostsReportResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/hosts-report.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): an administrator reads the yearly report on hosts (feature 94). */
export const hostsReportRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const report = new FastifyHostsReportController({ module: paymentsModule });

  fastify.get(
    '/admin/hosts-report',
    {
      schema: {
        tags: ['payments'],
        querystring: HostsReportQuerySchema,
        response: HostsReportResSchema,
      },
    },
    report.report.bind(report),
  );

  done();
};
