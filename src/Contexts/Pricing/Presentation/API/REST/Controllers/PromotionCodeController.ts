import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  CreatePromotionCodeCommandEvent,
  CreatePromotionCodeCommandHandler,
} from '@Contexts/Pricing/Application/Commands';
import { GetPromotionCodesQuery, GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';
import { PromotionCodeTaken } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

/** The body of a promotion code, as the request sent it: whether each value is allowed is the domain's to say. */
export interface PromotionCodeBody {
  code: string;
  percent: number;
  uses: number;
}

/** A listing's promotion codes: its host, or a manager of its organisation, creates and lists them (docs/adr/0045-promotion-codes.md). */
export class PromotionCodeController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async createPromotionCode(
    req: FastifyRequest<{ Params: { id: string }; Body: PromotionCodeBody }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(CreatePromotionCodeCommandHandler),
      CreatePromotionCodeCommandEvent.set({
        id: req.params.id,
        code: req.body.code,
        percent: req.body.percent,
        uses: req.body.uses,
      }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async getPromotionCodes(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetPromotionCodesQueryHandler)
      .handle({ id: req.params.id } satisfies GetPromotionCodesQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof ListingNotPriceable) reply.code(403);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof PromotionCodeTaken) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }

  private refuseQuery(reply: FastifyReply, error: Exception) {
    if (error instanceof ListingNotPriceable) reply.code(403);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
