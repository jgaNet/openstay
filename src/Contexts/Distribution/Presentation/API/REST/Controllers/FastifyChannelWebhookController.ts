import { FastifyReply, FastifyRequest } from 'fastify';

import { ReceiveChannelUpdateCommandEvent } from '@Contexts/Distribution/Application/Commands/ReceiveChannelUpdate/ReceiveChannelUpdateCommandEvent';
import { IChannelUpdates } from '@Contexts/Distribution/Application/Ports/IChannelUpdates';

/**
 * The channel manager's webhook over HTTP (ADR 151, webhooks-as-they-come). The updates port holds the request by the channel manager's
 * signature and reads its format: with no secret configured, a request that is not signed by it, or a body that is not an update, is
 * refused with 400, by name, and changes nothing — never a 5xx. A signed update is received, through the transport's helper, as anyone
 * may ask for it (ReceiveChannelUpdate is `anonymous`), and answered as the channel manager expects, `{ success, unique_id }`.
 */
export class FastifyChannelWebhookController {
  #updates: IChannelUpdates;

  constructor({ updates }: { updates: IChannelUpdates }) {
    this.#updates = updates;
  }

  async receive(req: FastifyRequest<{ Body: string }>, reply: FastifyReply) {
    const rawBody = typeof req.body === 'string' ? req.body : '';
    const reading = this.#updates.read(rawBody, req.headers);
    if (reading.outcome === 'unconfigured') {
      return reply
        .code(400)
        .send({ error: 'ChannelManagerNotConfigured', message: 'Port Ouvert holds no secret for the channel manager' });
    }
    if (reading.outcome === 'refused') {
      return reply.code(400).send({
        error: 'ChannelUpdateNotSigned',
        message: "The channel manager's signature is missing or does not match",
      });
    }
    if (reading.outcome === 'unreadable') {
      return reply
        .code(400)
        .send({ error: 'ChannelUpdateUnreadable', message: 'The body is not an update of the channel manager' });
    }

    const uniqueId = reading.updates.map(each => each.requestId).join(',');
    return reply.awaitCommand(
      ReceiveChannelUpdateCommandEvent.set({ channel: this.#updates.channel, updates: reading.updates }),
      { present: () => ({ success: true, unique_id: uniqueId }) },
    );
  }
}
