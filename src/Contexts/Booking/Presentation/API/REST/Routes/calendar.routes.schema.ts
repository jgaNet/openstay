// Shapes only (API-BODY-SHAPE): whether a date is a day and a range is one is the domain's to decide.
export const NightRangeBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

export const CalendarParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const CalendarQuerySchema = {
  type: 'object',
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' }, type: { type: 'string' } },
} as const;

export const CalendarCommandResSchema = {
  202: { type: 'object', properties: { operationId: { type: 'string' } } },
  400: RefusedSchema,
} as const;

export const GetCalendarResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', properties: { date: { type: 'string' }, available: { type: 'boolean' } } },
  },
  400: RefusedSchema,
  404: RefusedSchema,
} as const;
