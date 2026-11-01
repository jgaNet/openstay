/**
 * The bodies and the query string are checked for their shape only: a day is text, and the range it makes is the
 * domain's to refuse, as the operation's error (for a block or a free) or a 400 that names the rule (for a read).
 */
const RangeProperties = {
  from: { type: 'string' },
  to: { type: 'string' },
} as const;

export const NightRangeBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: RangeProperties,
} as const;

export const CalendarQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: RangeProperties,
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

export const ActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

export const GetCalendarResSchema = {
  200: {
    type: 'array',
    description: 'One night per entry, from the first night to the night before the last, in date order',
    items: {
      type: 'object',
      required: ['date', 'available'],
      properties: { date: { type: 'string' }, available: { type: 'boolean' } },
    },
  },
  400: { ...RefusedSchema, description: 'A range that makes no sense; the message names the rule it broke' },
  404: { ...RefusedSchema, description: 'No listing the caller can see has that id' },
} as const;
