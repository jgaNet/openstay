import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyAuditController } from '@Contexts/Backoffice/Presentation/API/REST/Controllers/FastifyAuditController';
import {
  AuditQuerySchema,
  ListAuditEntriesResSchema,
} from '@Contexts/Backoffice/Presentation/API/REST/Routes/audit.routes.schema';

/** Mounted at the root, with the full path: the administrators' audit log, read by subject (ADR 70). */
export const auditRoutes = function (
  fastify: FastifyInstance,
  { backofficeModule }: { backofficeModule: Module },
  done: () => void,
) {
  const audit = new FastifyAuditController({ module: backofficeModule });

  fastify.get(
    '/admin/audit',
    { schema: { tags: ['backoffice'], querystring: AuditQuerySchema, response: ListAuditEntriesResSchema } },
    audit.list.bind(audit),
  );

  done();
};
