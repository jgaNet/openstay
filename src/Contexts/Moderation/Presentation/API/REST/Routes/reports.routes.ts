import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReportsController } from '@Contexts/Moderation/Presentation/API/REST/Controllers/FastifyReportsController';
import {
  GetReportParamsSchema,
  GetReportResSchema,
  ReportListingBodySchema,
  ReportListingResSchema,
} from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes.schema';

/** Mounted at the root, with the full path: an administrator reads a report, and a signed-in account reports a listing (ADR 65). */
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

  fastify.post(
    '/listings/:id/report',
    { schema: { tags: ['moderation'], body: ReportListingBodySchema, response: ReportListingResSchema } },
    reports.reportListing.bind(reports),
  );

  done();
};
