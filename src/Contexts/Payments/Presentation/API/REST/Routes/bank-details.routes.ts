import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyBankDetailsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyBankDetailsController';
import {
  GetBankDetailsResSchema,
  GetPaymentInstructionsResSchema,
  ApplyBankDetailsProposalResSchema,
  GetBankDetailsProposalResSchema,
  ProposeBankDetailsBodySchema,
  ProposeBankDetailsResSchema,
  SetBankDetailsBodySchema,
  SetBankDetailsResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/bank-details.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): a host sets and reads the bank details they are paid on directly, proposes them to be
 * set on the person's approval (ADR 100), and the traveller of a booking whose payment is due reads where to transfer it (ADR 72).
 */
export const bankDetailsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyBankDetailsController({ module: paymentsModule });

  fastify.put(
    '/hosts/me/bank-details',
    { schema: { tags: ['payments'], body: SetBankDetailsBodySchema, response: SetBankDetailsResSchema } },
    controller.set.bind(controller),
  );
  fastify.get(
    '/hosts/me/bank-details',
    { schema: { tags: ['payments'], response: GetBankDetailsResSchema } },
    controller.read.bind(controller),
  );
  // The stored intention of setting the details (ADR 100): proposed, read in clear by the host and the approval page, applied.
  fastify.post(
    '/hosts/me/bank-details/proposals',
    { schema: { tags: ['payments'], body: ProposeBankDetailsBodySchema, response: ProposeBankDetailsResSchema } },
    controller.propose.bind(controller),
  );
  fastify.get(
    '/hosts/me/bank-details/proposals/:id',
    { schema: { tags: ['payments'], response: GetBankDetailsProposalResSchema } },
    controller.proposal.bind(controller),
  );
  fastify.post(
    '/hosts/me/bank-details/proposals/:id/apply',
    // No body schema: the body is the password or an approval, one or the other, and the controller checks its shape (ADR 100, ADR 156).
    { schema: { tags: ['payments'], response: ApplyBankDetailsProposalResSchema } },
    controller.apply.bind(controller),
  );
  fastify.get(
    '/bookings/:id/payment-instructions',
    { schema: { tags: ['payments'], response: GetPaymentInstructionsResSchema } },
    controller.instructions.bind(controller),
  );

  done();
};
