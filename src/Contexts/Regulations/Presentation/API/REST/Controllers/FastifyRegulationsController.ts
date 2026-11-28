import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetCityRegistrationCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityRegistration/SetCityRegistrationCommandEvent';
import { SetCityTouristTaxCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityTouristTax/SetCityTouristTaxCommandEvent';
import { SetCityNightCapCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityNightCap/SetCityNightCapCommandEvent';
import { GetCityNightCapQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityNightCap/GetCityNightCapQueryHandler';
import { GetCityRegistrationQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityRegistration/GetCityRegistrationQueryHandler';
import { GetCityTouristTaxesQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityTouristTaxes/GetCityTouristTaxesQueryHandler';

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
        from?: string;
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

  /** The tourist tax rules of a city, in the order of their start day: 200 with them, 401 to nobody signed in, 403 to anyone who is not an administrator. */
  async getTouristTaxes(req: FastifyRequest<{ Params: { city: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetCityTouristTaxesQueryHandler)
      .handle({ city: req.params.city }, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAllowed' ? 403 : 422;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** Answered at once, as the night cap is set or refused: 200 with the cap, 403 to anyone who is not an administrator, 422 to a cap that is not allowed. */
  async setNightCap(
    req: FastifyRequest<{ Params: { city: string }; Body: { nights: number | null } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(SetCityNightCapCommandEvent.set({ city: req.params.city, nights: req.body.nights }));
  }

  /** A city's night cap: 200 with `{ nights }`, `null` when it has none, 401 to nobody signed in, 403 to anyone who is not an administrator. */
  async getNightCap(req: FastifyRequest<{ Params: { city: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetCityNightCapQueryHandler)
      .handle({ city: req.params.city }, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAllowed' ? 403 : 422;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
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
