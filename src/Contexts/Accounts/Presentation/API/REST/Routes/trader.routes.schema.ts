/** The trader information a host gives: three texts, each checked by the domain for its length, so only their shape is here. */
export const DeclareTraderBodySchema = {
  type: 'object',
  required: ['legalName', 'registrationNumber', 'address'],
  properties: {
    legalName: { type: 'string' },
    registrationNumber: { type: 'string' },
    address: { type: 'string' },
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
    required: ['legalName', 'registrationNumber', 'address'],
    properties: {
      legalName: { type: 'string' },
      registrationNumber: { type: 'string' },
      address: { type: 'string' },
    },
  },
} as const;
