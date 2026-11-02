import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPaymentsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentsController';
import {
  OperationAcceptedSchema,
  PayoutAccountResSchema,
  WebhookBodySchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';
import { isSignedByProvider } from '@Contexts/Payments/Presentation/API/REST/signature';

/** A host's payout account under /v1/hosts/me/payout-account: opening is a command, reading a query. */
export const payoutAccountRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.post(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: OperationAcceptedSchema } },
    controller.openPayoutAccount.bind(controller),
  );
  fastify.get(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: PayoutAccountResSchema } },
    controller.payoutAccount.bind(controller),
  );

  done();
};

/**
 * The provider's webhooks at /v1/payments/webhook. Anyone may call it: the signature decides, and a call whose signature
 * does not match the secret, or has none, or is more than five minutes old, is refused 400 and changes nothing. The body
 * is read as sent, because the signature is over those bytes.
 */
export const webhookRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule, webhookSecret }: { paymentsModule: Module; webhookSecret?: string },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, raw, parsed) => {
    const body = raw as string;
    if (
      !isSignedByProvider({
        header: req.headers['provider-signature'] as string | undefined,
        body,
        secret: webhookSecret,
      })
    ) {
      return parsed(Object.assign(new Error('The signature does not match'), { statusCode: 400 }));
    }
    try {
      parsed(null, JSON.parse(body));
    } catch {
      parsed(Object.assign(new Error('The body is not JSON'), { statusCode: 400 }));
    }
  });

  fastify.post(
    '/payments/webhook',
    { schema: { tags: ['payments'], body: WebhookBodySchema, response: OperationAcceptedSchema } },
    controller.webhook.bind(controller),
  );

  done();
};
