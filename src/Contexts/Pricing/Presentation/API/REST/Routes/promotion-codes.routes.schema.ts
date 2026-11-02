// The shapes of the body and the answers, by type and by required fields only: whether a code is allowed, its percentage or
// its uses, is the domain's to refuse, with its own name, not the schema's.

export const PromotionCodeBodySchema = {
  type: 'object',
  required: ['code', 'percent', 'uses'],
  properties: {
    code: { type: 'string' },
    percent: { type: 'number' },
    uses: { type: 'number' },
  },
};

export const PromotionCodeIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const PromotionCodesResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'code', 'percent', 'uses', 'usesLeft'],
    properties: {
      id: { type: 'string' },
      code: { type: 'string' },
      percent: { type: 'number' },
      uses: { type: 'number' },
      usesLeft: { type: 'number' },
    },
  },
};
