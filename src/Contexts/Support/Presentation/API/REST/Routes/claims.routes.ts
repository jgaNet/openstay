import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyClaimsController } from '@Contexts/Support/Presentation/API/REST/Controllers/FastifyClaimsController';
import {
  AnswerClaimBodySchema,
  ClaimParamsSchema,
  DecideClaimBodySchema,
  GetClaimResSchema,
  ListClaimsResSchema,
  OpenClaimBodySchema,
} from '@Contexts/Support/Presentation/API/REST/Routes/claims.routes.schema';

/** Mounted at the root, with the full path: a stay's claims, a claim's answer and the administrators' decisions (request 71). */
export const claimRoutes = function (
  fastify: FastifyInstance,
  { supportModule }: { supportModule: Module },
  done: () => void,
) {
  const claims = new FastifyClaimsController({ module: supportModule });

  fastify.post(
    '/bookings/:id/claims',
    { schema: { tags: ['support'], params: ClaimParamsSchema, body: OpenClaimBodySchema } },
    claims.open.bind(claims),
  );

  // The host side claims a damage against the deposit an event venue holds (the event-venues storm).
  fastify.post(
    '/bookings/:id/damage-claims',
    { schema: { tags: ['support'], params: ClaimParamsSchema, body: OpenClaimBodySchema } },
    claims.openDamageClaim.bind(claims),
  );

  fastify.get(
    '/bookings/:id/claims',
    { schema: { tags: ['support'], params: ClaimParamsSchema, response: ListClaimsResSchema } },
    claims.listForBooking.bind(claims),
  );

  fastify.post(
    '/claims/:id/answer',
    { schema: { tags: ['support'], params: ClaimParamsSchema, body: AnswerClaimBodySchema } },
    claims.answer.bind(claims),
  );

  fastify.get(
    '/claims/:id',
    { schema: { tags: ['support'], params: ClaimParamsSchema, response: GetClaimResSchema } },
    claims.get.bind(claims),
  );

  fastify.post(
    '/admin/claims/:id/decide',
    { schema: { tags: ['support'], params: ClaimParamsSchema, body: DecideClaimBodySchema } },
    claims.decide.bind(claims),
  );

  fastify.get(
    '/admin/claims',
    { schema: { tags: ['support'], response: ListClaimsResSchema } },
    claims.listToDecide.bind(claims),
  );

  done();
};
