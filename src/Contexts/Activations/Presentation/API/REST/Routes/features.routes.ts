import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyFeaturesController } from '@Contexts/Activations/Presentation/API/REST/Controllers/FastifyFeaturesController';
import {
  AddFeatureBeneficiaryBodySchema,
  BeneficiaryParamsSchema,
  DecisionResSchema,
  ExtendFeatureReservationBodySchema,
  FeatureParamsSchema,
  GetFeatureResSchema,
  GetMyReservedFeaturesResSchema,
  ListFeaturesResSchema,
  ListReservedFeaturesResSchema,
  ReserveFeatureBodySchema,
} from '@Contexts/Activations/Presentation/API/REST/Routes/features.routes.schema';

/**
 * Mounted at the root, with the full path (the feature-reservations storm): the reservable features and the administrators' decisions
 * on them, the features reserved now as anyone reads them, and the reservations a signed-in account benefits from.
 */
export const featureRoutes = function (
  fastify: FastifyInstance,
  { activationsModule }: { activationsModule: Module },
  done: () => void,
) {
  const features = new FastifyFeaturesController({ module: activationsModule });

  fastify.get(
    '/admin/features',
    { schema: { tags: ['activations'], response: ListFeaturesResSchema } },
    features.list.bind(features),
  );

  fastify.get(
    '/admin/features/:feature',
    { schema: { tags: ['activations'], params: FeatureParamsSchema, response: GetFeatureResSchema } },
    features.get.bind(features),
  );

  fastify.post(
    '/admin/features/:feature/reserve',
    {
      schema: {
        tags: ['activations'],
        params: FeatureParamsSchema,
        body: ReserveFeatureBodySchema,
        response: DecisionResSchema,
      },
    },
    features.reserve.bind(features),
  );

  fastify.post(
    '/admin/features/:feature/beneficiaries',
    {
      schema: {
        tags: ['activations'],
        params: FeatureParamsSchema,
        body: AddFeatureBeneficiaryBodySchema,
        response: DecisionResSchema,
      },
    },
    features.addBeneficiary.bind(features),
  );

  fastify.post(
    '/admin/features/:feature/beneficiaries/:beneficiary/remove',
    // No body schema: the body is optional (the web sends none, Fastify would refuse its absence), and the controller checks its shape.
    { schema: { tags: ['activations'], params: BeneficiaryParamsSchema, response: DecisionResSchema } },
    features.removeBeneficiary.bind(features),
  );

  fastify.post(
    '/admin/features/:feature/extend',
    {
      schema: {
        tags: ['activations'],
        params: FeatureParamsSchema,
        body: ExtendFeatureReservationBodySchema,
        response: DecisionResSchema,
      },
    },
    features.extend.bind(features),
  );

  fastify.post(
    '/admin/features/:feature/open',
    // No body schema: the body is optional, as above.
    { schema: { tags: ['activations'], params: FeatureParamsSchema, response: DecisionResSchema } },
    features.open.bind(features),
  );

  fastify.get(
    '/features/reserved',
    { schema: { tags: ['activations'], response: ListReservedFeaturesResSchema } },
    features.listReserved.bind(features),
  );

  fastify.get(
    '/features/mine',
    { schema: { tags: ['activations'], response: GetMyReservedFeaturesResSchema } },
    features.mine.bind(features),
  );

  done();
};
