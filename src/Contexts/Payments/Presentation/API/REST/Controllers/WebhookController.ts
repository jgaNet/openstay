import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  ApplyProviderEventEventCommandEvent,
  ApplyProviderEventCommandHandler,
  ApplyProviderPaymentEventEventCommandEvent,
  ApplyProviderPaymentEventCommandHandler,
  ApplyProviderPayoutEventCommandHandler,
  ApplyProviderPayoutEventEventCommandEvent,
} from '@Contexts/Payments/Application/Commands';
import { isFromProvider } from '@Contexts/Payments/Presentation/API/REST/providerSignature';

/**
 * The provider's webhooks. The signature is checked on the body as it was sent, before anything else: one that does
 * not hold is refused with 400 and changes nothing. One that holds is answered 200 once handled or ignored; if handling
 * it failed, the answer is not 2xx and the provider sends it again.
 */
export class WebhookController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async receive(req: FastifyRequest, reply: FastifyReply) {
    const raw = typeof req.body === 'string' ? req.body : '';
    const header = req.headers['provider-signature'];
    if (!isFromProvider(raw, Array.isArray(header) ? header[0] : header)) {
      reply.code(400);
      return { message: 'The signature does not match' };
    }

    let body: { id?: unknown; type?: unknown; created?: unknown; data?: unknown };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return {};
      body = parsed;
    } catch {
      return {};
    }

    const payload = { id: body.id, type: body.type, created: body.created, data: body.data };
    const type = typeof body.type === 'string' ? body.type : '';
    const isPayment = type.startsWith('payment.') || type.startsWith('refund.') || type.startsWith('dispute.');
    const isPayout = type.startsWith('payout.');
    // A payment's events, and its refunds', go to the command that records payments; a payout's to the one that records payouts;
    // every other event to the payout accounts' one.
    const result = isPayment
      ? await answerAtOnce(
          this.#module.getCommand(ApplyProviderPaymentEventCommandHandler),
          ApplyProviderPaymentEventEventCommandEvent.set(payload),
          req.executionContext,
        )
      : isPayout
        ? await answerAtOnce(
            this.#module.getCommand(ApplyProviderPayoutEventCommandHandler),
            ApplyProviderPayoutEventEventCommandEvent.set(payload),
            req.executionContext,
          )
        : await answerAtOnce(
            this.#module.getCommand(ApplyProviderEventCommandHandler),
            ApplyProviderEventEventCommandEvent.set(payload),
            req.executionContext,
          );
    if (result.isFailure()) {
      reply.code(500);
      return { message: result.error.message };
    }
    return {};
  }
}
