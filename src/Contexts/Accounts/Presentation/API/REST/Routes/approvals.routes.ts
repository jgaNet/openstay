import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyApprovalController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyApprovalController';
import {
  ApprovalParamsSchema,
  GetApprovalResSchema,
  GetMyApprovalsResSchema,
  GrantApprovalResSchema,
  RequestApprovalBodySchema,
  RequestApprovalResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/approvals.routes.schema';

/** Mounted from the root, with full paths, as the account routes are (ADR 16). */
export const approvalRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyApprovalController({ module: accountsModule });

  fastify.post(
    '/accounts/me/approvals',
    { schema: { tags: ['accounts'], body: RequestApprovalBodySchema, response: RequestApprovalResSchema } },
    controller.request.bind(controller),
  );

  fastify.get(
    '/accounts/me/approvals',
    { schema: { tags: ['accounts'], response: GetMyApprovalsResSchema } },
    controller.getMyApprovals.bind(controller),
  );

  fastify.get(
    '/accounts/me/approvals/:id',
    { schema: { tags: ['accounts'], params: ApprovalParamsSchema, response: GetApprovalResSchema } },
    controller.getApproval.bind(controller),
  );

  fastify.post(
    '/accounts/me/approvals/:id/grant',
    { schema: { tags: ['accounts'], params: ApprovalParamsSchema, response: GrantApprovalResSchema } },
    controller.grant.bind(controller),
  );

  fastify.post(
    '/accounts/me/approvals/:id/refuse',
    { schema: { tags: ['accounts'], params: ApprovalParamsSchema, response: GrantApprovalResSchema } },
    controller.refuse.bind(controller),
  );

  fastify.post(
    '/accounts/me/approvals/:id/retry',
    { schema: { tags: ['accounts'], params: ApprovalParamsSchema, response: GrantApprovalResSchema } },
    controller.retry.bind(controller),
  );

  done();
};
