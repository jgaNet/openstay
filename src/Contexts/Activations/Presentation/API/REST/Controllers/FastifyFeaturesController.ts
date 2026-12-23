import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ReserveFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/ReserveFeature/ReserveFeatureCommandEvent';
import { AddFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/AddFeatureBeneficiary/AddFeatureBeneficiaryCommandEvent';
import { RemoveFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/RemoveFeatureBeneficiary/RemoveFeatureBeneficiaryCommandEvent';
import { ExtendFeatureReservationCommandEvent } from '@Contexts/Activations/Application/Commands/ExtendFeatureReservation/ExtendFeatureReservationCommandEvent';
import { OpenFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/OpenFeature/OpenFeatureCommandEvent';
import { ListFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListFeatures/ListFeaturesQueryHandler';
import { GetFeatureQueryHandler } from '@Contexts/Activations/Application/Queries/GetFeature/GetFeatureQueryHandler';
import { ListReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListReservedFeatures/ListReservedFeaturesQueryHandler';
import { GetMyReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/GetMyReservedFeatures/GetMyReservedFeaturesQueryHandler';

type Feature = { Params: { feature: string } };

/**
 * The reservable features over HTTP (the feature-reservations storm): an administrator reads them and decides on each, answered at once
 * with the decision or a refusal named by its rule; anyone reads the features reserved now, and a signed-in account its own
 * reservations.
 */
export class FastifyFeaturesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Every reservable feature with its activation; only an administrator reads them. */
  async list(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(ListFeaturesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error);
    return result.data;
  }

  /** One reservable feature with its activation and digest; 404, named UnknownFeature, for one the code does not declare. */
  async get(req: FastifyRequest<Feature>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetFeatureQueryHandler)
      .handle({ feature: req.params.feature }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error);
    return result.data;
  }

  /** Reserves the feature: the decision once it is taken, a refusal named by its rule otherwise. */
  async reserve(
    req: FastifyRequest<Feature & { Body: { beneficiaries: unknown[]; until: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ReserveFeatureCommandEvent.set({
        feature: req.params.feature,
        beneficiaries: req.body.beneficiaries,
        until: req.body.until,
        approvalId: req.body.approvalId,
      }),
    );
  }

  /** Adds a beneficiary to the feature's reservation: the reservation now, a refusal named by its rule otherwise. */
  async addBeneficiary(
    req: FastifyRequest<Feature & { Body: { beneficiary: unknown; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      AddFeatureBeneficiaryCommandEvent.set({
        feature: req.params.feature,
        beneficiary: req.body.beneficiary,
        approvalId: req.body.approvalId,
      }),
    );
  }

  /** Takes a beneficiary, `organisation:<id>` or `account:<id>`, out of the feature's reservation. */
  async removeBeneficiary(
    req: FastifyRequest<{ Params: { feature: string; beneficiary: string }; Body?: unknown }>,
    reply: FastifyReply,
  ) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.awaitCommand(
      RemoveFeatureBeneficiaryCommandEvent.set({
        feature: req.params.feature,
        beneficiary: req.params.beneficiary,
        approvalId,
      }),
    );
  }

  /** Extends the feature's reservation to a later end: the reservation now, a refusal named by its rule otherwise. */
  async extend(req: FastifyRequest<Feature & { Body: { until: string; approvalId?: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(
      ExtendFeatureReservationCommandEvent.set({
        feature: req.params.feature,
        until: req.body.until,
        approvalId: req.body.approvalId,
      }),
    );
  }

  /** Opens the feature to everyone, for good: the feature, open, a refusal named by its rule otherwise. */
  async open(req: FastifyRequest<Feature & { Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.awaitCommand(OpenFeatureCommandEvent.set({ feature: req.params.feature, approvalId }));
  }

  /** The features reserved now, signed in or not: never to whom. */
  async listReserved(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(ListReservedFeaturesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error);
    return result.data;
  }

  /** The reservations the signed-in account benefits from. */
  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyReservedFeaturesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error);
    return result.data;
  }

  #refuse(reply: FastifyReply, error: { type: string; message: string }) {
    const status = error.type === 'NotAllowed' ? 403 : error.type === 'UnknownFeature' ? 404 : 422;
    return reply.code(status).send({ error: error.type, message: error.message });
  }
}

/** The shape of an optional `{ approvalId }` body (ADR 100): the id, undefined when no body or none was sent, INVALID otherwise. */
const INVALID = Symbol('invalid body');
function optionalApprovalId(body: unknown): string | undefined | typeof INVALID {
  if (body === undefined || body === null || body === '') return undefined;
  if (typeof body !== 'object') return INVALID;
  const approvalId = (body as { approvalId?: unknown }).approvalId;
  if (approvalId === undefined) return undefined;
  return typeof approvalId === 'string' ? approvalId : INVALID;
}
