import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { WebhookController } from '@Contexts/Payments/Presentation/API/REST/Controllers/WebhookController';

/**
 * The provider's webhook. Its body is kept as it was sent, as a string: the signature is of those bytes, so nothing
 * parses it before the controller has checked it. Anyone may call the route; the signature decides.
 */
export const webhookRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new WebhookController({ module: paymentsModule });

  fastify.addContentTypeParser('*', { parseAs: 'string' }, (_request, body, next) => next(null, body));
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, next) => next(null, body));

  fastify.post('/payments/webhook', controller.receive.bind(controller));

  done();
};
