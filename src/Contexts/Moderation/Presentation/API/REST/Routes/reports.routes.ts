import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReportsController } from '@Contexts/Moderation/Presentation/API/REST/Controllers/FastifyReportsController';
import {
  GetReportParamsSchema,
  GetReportResSchema,
} from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes.schema';

/** Mounted at the root, with the full path: an administrator reads a report. */
export const reportRoutes = function (
  fastify: FastifyInstance,
  { moderationModule }: { moderationModule: Module },
  done: () => void,
) {
  const reports = new FastifyReportsController({ module: moderationModule });

  fastify.get(
    '/admin/reports/:id',
    { schema: { tags: ['moderation'], params: GetReportParamsSchema, response: GetReportResSchema } },
    reports.get.bind(reports),
  );

  done();
};
