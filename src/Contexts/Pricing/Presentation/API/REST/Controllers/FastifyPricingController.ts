import { FastifyReply, FastifyRequest } from 'fastify';

import { CommandEvent } from '@Architecture/Domain';

import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';

type IdParams = { Params: { id: string } };

/** Pricing's HTTP face: every change is a command answered 202 with its operation id. */
export class FastifyPricingController {
  async setExtraGuests(
    req: FastifyRequest<IdParams & { Body: { fromGuests: number; perGuestPerNight: number } }>,
    reply: FastifyReply,
  ) {
    const { fromGuests, perGuestPerNight } = req.body;
    return this.accept(
      reply,
      SetExtraGuestFeeCommandEvent.set({ listingId: req.params.id, fromGuests, perGuestPerNight }),
      req,
    );
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
