import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetCityRegistrationCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityRegistration/SetCityRegistrationCommandEvent';
import { SetCityTouristTaxCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityTouristTax/SetCityTouristTaxCommandEvent';
import { GetCityRegistrationQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityRegistration/GetCityRegistrationQueryHandler';

/** The city rules over HTTP (feature 79): an administrator sets one and anyone reads it. A city's tourist tax is set the same way (feature 91). */
export class FastifyRegulationsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, as the rule is set or refused: 200 with the rule, 403 to anyone who is not an administrator, 422 to a pattern that is not one. */
  async set(
    req: FastifyRequest<{ Params: { city: string }; Body: { required: boolean; pattern: string | null } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      SetCityRegistrationCommandEvent.set({
        city: req.params.city,
        required: req.body.required,
        pattern: req.body.pattern,
      }),
    );
  }

  /** Answered at once, as the tourist tax is set or refused: 200 with the rule, 403 to anyone who is not an administrator, 422 to a rule that is not allowed. */
  async setTouristTax(
    req: FastifyRequest<{
      Params: { city: string };
      Body: {
        kind: string;
        amount?: number;
        percent?: number;
        capPerGuestNight?: number;
        childrenUnder?: number | null;
      };
    }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(SetCityTouristTaxCommandEvent.set({ city: req.params.city, ...req.body }));
  }

  /** The rule of a city, `{ required: false, pattern: null }` when it has none; anyone may read it. */
  async get(req: FastifyRequest<{ Params: { city: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetCityRegistrationQueryHandler)
      .handle({ city: req.params.city }, req.executionContext);
    if (result.isFailure()) return reply.code(422).send({ error: result.error.type, message: result.error.message });
    return result.data;
  }
}
