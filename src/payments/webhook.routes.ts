import type { FastifyInstance } from 'fastify';
import { isRecord } from '../listings/listing-description';
import type { PayoutAccountStore } from './payout-account-store';
import { verifyWebhookSignature } from './webhook-signature';

/**
 * Registers the payment provider's webhook on `api`, which is already under the API prefix. A webhook is refused with 400
 * and changes nothing unless its signature is valid under `secret` and it is recent. A valid one is answered 2xx, whether
 * it changes anything or not.
 */
export async function registerPaymentWebhookRoutes(
  api: FastifyInstance,
  payouts: PayoutAccountStore,
  secret: string | undefined,
): Promise<void> {
  await api.register(async webhooks => {
    // The body is kept as it was sent, since the signature is over those exact bytes, whatever its content type: the
    // JSON type is named too, since the application's own parser for it would otherwise parse the body first.
    const keepBody = (_request: unknown, body: string, done: (error: null, body: string) => void) => done(null, body);
    webhooks.addContentTypeParser('application/json', { parseAs: 'string' }, keepBody);
    webhooks.addContentTypeParser('*', { parseAs: 'string' }, keepBody);

    webhooks.post('/payments/webhook', async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      if (
        !verifyWebhookSignature(request.headers['provider-signature'] as string | undefined, raw, secret, Date.now())
      ) {
        return reply.code(400).send({ error: 'the webhook signature is not valid' });
      }
      let event: unknown;
      try {
        event = JSON.parse(raw);
      } catch {
        return reply.code(400).send({ error: 'the webhook body must be JSON' });
      }
      if (isRecord(event) && event.type === 'account.updated' && isRecord(event.data)) {
        const { id, status } = event.data;
        // Only the provider's word that an account is enabled or disabled moves it: pending is where it starts.
        if (typeof id === 'string' && (status === 'enabled' || status === 'disabled')) {
          payouts.setStatus(id, status);
        }
      }
      return reply.code(204).send();
    });
  });
}
