import { Result } from '@Architecture/Domain';

import { ReserveFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/ReserveFeature/ReserveFeatureCommandEvent';
import { AddFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/AddFeatureBeneficiary/AddFeatureBeneficiaryCommandEvent';
import { RemoveFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/RemoveFeatureBeneficiary/RemoveFeatureBeneficiaryCommandEvent';
import { ExtendFeatureReservationCommandEvent } from '@Contexts/Activations/Application/Commands/ExtendFeatureReservation/ExtendFeatureReservationCommandEvent';
import { OpenFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/OpenFeature/OpenFeatureCommandEvent';
import { ListFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListFeatures/ListFeaturesQueryHandler';
import { GetFeatureQueryHandler } from '@Contexts/Activations/Application/Queries/GetFeature/GetFeatureQueryHandler';
import { ListReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListReservedFeatures/ListReservedFeaturesQueryHandler';
import { GetMyReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/GetMyReservedFeatures/GetMyReservedFeaturesQueryHandler';
import {
  AddFeatureBeneficiaryBodySchema,
  BeneficiaryParamsSchema,
  DecisionResSchema,
  ExtendFeatureReservationBodySchema,
  GetFeatureResSchema,
  GetMyReservedFeaturesResSchema,
  ListFeaturesResSchema,
  ListReservedFeaturesResSchema,
  ReserveFeatureBodySchema,
} from '@Contexts/Activations/Presentation/API/REST/Routes/features.routes.schema';

import { answer, Operation, outcomeOf, str, withId, type Answers, type JsonSchema } from './table';

const body = (schemas: unknown): JsonSchema => schemas as JsonSchema;
const decision = answer(DecisionResSchema as unknown as Answers);
const FEATURE = { type: 'string', description: 'The feature’s name, as list_features answers it' } as const;
/** The approval a decision runs on, as the route's optional body carries it (ADR 117). */
const APPROVAL = (ReserveFeatureBodySchema as unknown as { properties: { approvalId: JsonSchema } }).properties
  .approvalId;

/**
 * The feature reservations over MCP (the feature-reservations storm, ADR 219), as the administrators' decisions of Moderation are
 * (ADR 117): the reservable features and one of them with the digest an approval of a decision on it binds, read by an administrator;
 * each decision — reserve, add or take out a beneficiary, extend, open to everyone — on the administrator's approval, with the
 * feature's name as the intention and the arguments the approval carries beside it. Anyone reads the features reserved now, never to
 * whom; a signed-in account reads the reservations it benefits from. The handlers decide who is an administrator.
 */
export const activationOperations: Operation[] = [
  {
    name: 'ListFeatures',
    kind: 'query',
    context: 'Activations',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListFeaturesResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application.getModule('Activations').getQuery(ListFeaturesQueryHandler).handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetFeature',
    kind: 'query',
    context: 'Activations',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['feature'], properties: { feature: FEATURE } },
    output: answer(GetFeatureResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Activations')
        .getQuery(GetFeatureQueryHandler)
        .handle({ feature: String(input.feature) }, context);
    },
  },
  {
    name: 'ReserveFeature',
    kind: 'command',
    context: 'Activations',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('feature', body(ReserveFeatureBodySchema), { feature: FEATURE }),
    output: decision,
    command: input =>
      ReserveFeatureCommandEvent.set({
        feature: String(input.feature),
        beneficiaries: input.beneficiaries as unknown[],
        until: String(input.until),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'AddFeatureBeneficiary',
    kind: 'command',
    context: 'Activations',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('feature', body(AddFeatureBeneficiaryBodySchema), { feature: FEATURE }),
    output: decision,
    command: input =>
      AddFeatureBeneficiaryCommandEvent.set({
        feature: String(input.feature),
        beneficiary: input.beneficiary,
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'RemoveFeatureBeneficiary',
    kind: 'command',
    context: 'Activations',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: {
      type: 'object',
      required: ['feature', 'beneficiary'],
      properties: {
        feature: FEATURE,
        beneficiary: (BeneficiaryParamsSchema as unknown as { properties: { beneficiary: JsonSchema } }).properties
          .beneficiary,
        approvalId: APPROVAL,
      },
    },
    output: decision,
    command: input =>
      RemoveFeatureBeneficiaryCommandEvent.set({
        feature: String(input.feature),
        beneficiary: String(input.beneficiary),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'ExtendFeatureReservation',
    kind: 'command',
    context: 'Activations',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('feature', body(ExtendFeatureReservationBodySchema), { feature: FEATURE }),
    output: decision,
    command: input =>
      ExtendFeatureReservationCommandEvent.set({
        feature: String(input.feature),
        until: String(input.until),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'OpenFeature',
    kind: 'command',
    context: 'Activations',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: { type: 'object', required: ['feature'], properties: { feature: FEATURE, approvalId: APPROVAL } },
    output: decision,
    command: input =>
      OpenFeatureCommandEvent.set({ feature: String(input.feature), approvalId: str(input.approvalId) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'ListReservedFeatures',
    kind: 'query',
    context: 'Activations',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListReservedFeaturesResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Activations')
        .getQuery(ListReservedFeaturesQueryHandler)
        .handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetMyReservedFeatures',
    kind: 'query',
    context: 'Activations',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetMyReservedFeaturesResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Activations')
        .getQuery(GetMyReservedFeaturesQueryHandler)
        .handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
];
