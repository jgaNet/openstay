/**
 * The consumer mediator a professional host adheres to (terms, article 6.9): both texts or none at all. The domain checks the name's
 * length and that the website is an https address, so only their shape is here.
 */
const MediatorSchema = {
  type: ['object', 'null'],
  required: ['name', 'website'],
  properties: {
    name: { type: 'string' },
    website: { type: 'string' },
  },
} as const;

/**
 * The trader information a host gives: three texts, each checked by the domain for its length, so only their shape is here, and
 * the consumer mediator, which may be left out.
 */
export const DeclareTraderBodySchema = {
  type: 'object',
  required: ['legalName', 'registrationNumber', 'address'],
  properties: {
    legalName: { type: 'string' },
    registrationNumber: { type: 'string' },
    address: { type: 'string' },
    mediator: MediatorSchema,
  },
} as const;

export const DeclareTraderResSchema = {
  202: {
    description: 'Accepted: the outcome is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const ClearTraderResSchema = DeclareTraderResSchema;

/** A host's trader information as its owner reads it. */
export const GetTraderResSchema = {
  200: {
    type: 'object',
    required: ['legalName', 'registrationNumber', 'address', 'mediator'],
    properties: {
      legalName: { type: 'string' },
      registrationNumber: { type: 'string' },
      address: { type: 'string' },
      mediator: MediatorSchema,
    },
  },
} as const;
