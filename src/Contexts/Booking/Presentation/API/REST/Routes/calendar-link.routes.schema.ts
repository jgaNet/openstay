const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const UrlSchema = {
  type: 'object',
  required: ['url'],
  properties: { url: { type: 'string', description: 'The path of the calendar file, from the server root' } },
} as const;

/** The address of a listing's calendar: a 200 with the address, and 401 or 404 for a caller who may not have it. */
export const GetCalendarLinkResSchema = {
  200: UrlSchema,
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller manages has that id' },
} as const;

/** Rotating answers the new address at once; a caller who may not rotate it is refused at once. */
export const RotateCalendarLinkResSchema = {
  200: UrlSchema,
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller manages has that id' },
} as const;

export const ExportCalendarResSchema = {
  200: { type: 'string', description: 'An iCalendar file (RFC 5545), text/calendar' },
  404: { ...RefusedSchema, description: 'No listing has that secret address, or it was replaced' },
} as const;
