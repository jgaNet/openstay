import { FastifyInstance } from 'fastify';

import { FastifyWebhookController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyWebhookController';
import { IWebhookSignatures } from '@Contexts/Payments/Application/Ports/IWebhookSignatures';
import { WebhookResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/webhooks.routes.schema';

/**
 * The provider's webhooks, at `POST /payments/webhook` (docs/adr/0031). The provider signs the body as it was sent, so this
 * route keeps the JSON body as text and the controller reads it: the parser is scoped to this plugin, and the other routes
 * keep the default one.
 */
export const webhookRoutes = function (
  fastify: FastifyInstance,
  { webhookSignatures }: { webhookSignatures: IWebhookSignatures },
  done: () => void,
) {
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, next) => {
    next(null, body);
  });

  const controller = new FastifyWebhookController({ signatures: webhookSignatures });

  fastify.post(
    '/payments/webhook',
    { schema: { tags: ['payments'], response: WebhookResSchema } },
    controller.receive.bind(controller),
  );

  done();
};
