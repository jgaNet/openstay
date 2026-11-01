// The shapes of the body, the query and the answer, by type and by required fields only: whether a day is real,
// or a range has a night and at most 365 of them, is the domain's to refuse, with its own name, not the schema's.

export const NightsBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
};

export const CalendarQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
};

export const CalendarResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['date', 'available'],
    properties: {
      date: { type: 'string' },
      available: { type: 'boolean' },
    },
  },
};
