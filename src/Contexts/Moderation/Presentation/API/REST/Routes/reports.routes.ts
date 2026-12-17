import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReportsController } from '@Contexts/Moderation/Presentation/API/REST/Controllers/FastifyReportsController';
import {
  AnswerAppealResSchema,
  AppealReportBodySchema,
  AppealReportResSchema,
  ListOpenAppealsResSchema,
  CloseReportBodySchema,
  CloseReportResSchema,
  GetReportResSchema,
  ListOpenReportsResSchema,
  ReportExperienceBodySchema,
  ReportExperienceResSchema,
  ReportListingBodySchema,
  ReportListingResSchema,
  ReportParamsSchema,
} from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes.schema';

/**
 * Mounted at the root, with the full path: the administrators' queue and reports, and a signed-in account's report of a listing (ADR 65,
 * 66) or of an experience (the experience-catalog storm); the appeal of an upheld decision by the person it concerns, and the
 * administrators' appeals and answers to them (ADR 154).
 */
export const reportRoutes = function (
  fastify: FastifyInstance,
  { moderationModule }: { moderationModule: Module },
  done: () => void,
) {
  const reports = new FastifyReportsController({ module: moderationModule });

  fastify.get(
    '/admin/reports',
    { schema: { tags: ['moderation'], response: ListOpenReportsResSchema } },
    reports.list.bind(reports),
  );

  fastify.get(
    '/admin/reports/:id',
    { schema: { tags: ['moderation'], params: ReportParamsSchema, response: GetReportResSchema } },
    reports.get.bind(reports),
  );

  fastify.post(
    '/admin/reports/:id/dismiss',
    {
      schema: {
        tags: ['moderation'],
        params: ReportParamsSchema,
        body: CloseReportBodySchema,
        response: CloseReportResSchema,
      },
    },
    reports.dismiss.bind(reports),
  );

  fastify.post(
    '/admin/reports/:id/uphold',
    {
      schema: {
        tags: ['moderation'],
        params: ReportParamsSchema,
        body: CloseReportBodySchema,
        response: CloseReportResSchema,
      },
    },
    reports.uphold.bind(reports),
  );

  fastify.get(
    '/admin/appeals',
    { schema: { tags: ['moderation'], response: ListOpenAppealsResSchema } },
    reports.listAppeals.bind(reports),
  );

  fastify.post(
    '/admin/reports/:id/appeal/confirm',
    {
      schema: {
        tags: ['moderation'],
        params: ReportParamsSchema,
        body: CloseReportBodySchema,
        response: AnswerAppealResSchema,
      },
    },
    reports.confirmAppeal.bind(reports),
  );

  fastify.post(
    '/admin/reports/:id/appeal/reverse',
    {
      schema: {
        tags: ['moderation'],
        params: ReportParamsSchema,
        body: CloseReportBodySchema,
        response: AnswerAppealResSchema,
      },
    },
    reports.reverseAppeal.bind(reports),
  );

  fastify.post(
    '/reports/:id/appeal',
    {
      schema: {
        tags: ['moderation'],
        params: ReportParamsSchema,
        body: AppealReportBodySchema,
        response: AppealReportResSchema,
      },
    },
    reports.appeal.bind(reports),
  );

  fastify.post(
    '/listings/:id/report',
    { schema: { tags: ['moderation'], body: ReportListingBodySchema, response: ReportListingResSchema } },
    reports.reportListing.bind(reports),
  );

  fastify.post(
    '/experiences/:id/report',
    { schema: { tags: ['moderation'], body: ReportExperienceBodySchema, response: ReportExperienceResSchema } },
    reports.reportExperience.bind(reports),
  );

  done();
};
