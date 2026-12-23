/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const UnauthenticatedSchema = {
  type: 'object',
  required: ['message'],
  properties: { message: { type: 'string' } },
} as const;

const ApprovalIdProperty = {
  type: 'string',
  description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
} as const;

/** An organisation or an account, by its id: the shape only; which kinds exist is the domain's to refuse (API-BODY-SHAPE). */
const BeneficiarySchema = {
  type: 'object',
  required: ['kind', 'id'],
  properties: {
    kind: { type: 'string', description: '`organisation` or `account`' },
    id: { type: 'string' },
  },
} as const;

/** The feature's public name, in the path; a beneficiary is written `organisation:<id>` or `account:<id>`. */
export const FeatureParamsSchema = {
  type: 'object',
  required: ['feature'],
  properties: { feature: { type: 'string' } },
} as const;

export const BeneficiaryParamsSchema = {
  type: 'object',
  required: ['feature', 'beneficiary'],
  properties: {
    feature: { type: 'string' },
    beneficiary: { type: 'string', description: '`organisation:<id>` or `account:<id>`' },
  },
} as const;

/** The shape only: whether the end is a date, in the future, at most twelve months away, is the domain's to refuse. */
export const ReserveFeatureBodySchema = {
  type: 'object',
  required: ['beneficiaries', 'until'],
  properties: {
    beneficiaries: { type: 'array', items: BeneficiarySchema },
    until: { type: 'string', description: 'The end of the reservation, an ISO 8601 date' },
    approvalId: ApprovalIdProperty,
  },
} as const;

export const AddFeatureBeneficiaryBodySchema = {
  type: 'object',
  required: ['beneficiary'],
  properties: { beneficiary: BeneficiarySchema, approvalId: ApprovalIdProperty },
} as const;

export const ExtendFeatureReservationBodySchema = {
  type: 'object',
  required: ['until'],
  properties: {
    until: { type: 'string', description: 'The new end of the reservation, an ISO 8601 date' },
    approvalId: ApprovalIdProperty,
  },
} as const;

const BeneficiariesSchema = { type: 'array', items: BeneficiarySchema } as const;

const StateSchema = {
  type: 'string',
  enum: ['unreserved', 'reserved', 'open'],
  description: 'Never reserved, reserved until its date, or open to everyone for good',
} as const;

/** What a decision answers: the feature, how it stands, the end of its reservation, and its beneficiaries (none once open). */
const DecisionSchema = {
  type: 'object',
  required: ['feature', 'state', 'until', 'beneficiaries'],
  properties: {
    feature: { type: 'string' },
    state: StateSchema,
    until: { type: ['string', 'null'] },
    beneficiaries: BeneficiariesSchema,
  },
} as const;

export const DecisionResSchema = {
  200: DecisionSchema,
  401: UnauthenticatedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
  409: RefusedSchema,
  422: RefusedSchema,
} as const;

/** A reservable feature as an administrator reads it, with the digest an approval of a decision on it binds (ADR 117). */
const FeatureSchema = {
  type: 'object',
  required: ['feature', 'description', 'state', 'until', 'beneficiaries', 'openedAt', 'digest'],
  properties: {
    feature: { type: 'string' },
    description: { type: 'string' },
    state: StateSchema,
    until: { type: ['string', 'null'] },
    beneficiaries: BeneficiariesSchema,
    openedAt: { type: ['string', 'null'] },
    digest: { type: 'string', description: 'What an approval of a decision on the feature binds (ADR 117)' },
  },
} as const;

export const ListFeaturesResSchema = {
  200: { type: 'array', items: FeatureSchema },
  401: UnauthenticatedSchema,
  403: RefusedSchema,
} as const;

export const GetFeatureResSchema = {
  200: FeatureSchema,
  401: UnauthenticatedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** A feature reserved now, as anyone reads it: never to whom. */
export const ListReservedFeaturesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['feature', 'description', 'until'],
      properties: {
        feature: { type: 'string' },
        description: { type: 'string' },
        until: { type: 'string', description: 'When it opens to everyone' },
      },
    },
  },
} as const;

/** A reservation the caller benefits from, and which of its own it names. */
export const GetMyReservedFeaturesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['feature', 'description', 'until', 'beneficiaries'],
      properties: {
        feature: { type: 'string' },
        description: { type: 'string' },
        until: { type: 'string', description: 'When it opens to everyone' },
        beneficiaries: BeneficiariesSchema,
      },
    },
  },
  401: UnauthenticatedSchema,
} as const;
