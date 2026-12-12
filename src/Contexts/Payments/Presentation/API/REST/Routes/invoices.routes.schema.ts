const nullableString = { type: ['string', 'null'] } as const;

const accepted = {
  202: {
    description: 'Accepted: the outcome is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

const refusal = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const seller = {
  type: 'object',
  required: ['name', 'address', 'registrationNumber', 'vatNumber', 'vatMention'],
  properties: {
    name: { type: 'string' },
    address: { type: 'string' },
    registrationNumber: nullableString,
    vatNumber: nullableString,
    vatMention: { type: 'string' },
  },
} as const;

/** One invoice or credit note, as a page prints it (traveller invoices). Amounts in cents, all taxes included. */
const documentProperties = {
  id: { type: 'string' },
  kind: { type: 'string', enum: ['invoice', 'credit-note'] },
  status: { type: 'string', enum: ['awaiting-host', 'issued'] },
  number: nullableString,
  issuedAt: nullableString,
  requestedAt: { type: 'string' },
  bookingId: { type: 'string' },
  creditedNumber: nullableString,
  replacesNumber: nullableString,
  replacedByNumber: nullableString,
  seller: { anyOf: [seller, { type: 'null' }] },
  billedTo: {
    type: 'object',
    required: ['kind', 'name', 'address', 'vatNumber'],
    properties: {
      kind: { type: 'string', enum: ['person', 'company'] },
      name: { type: 'string' },
      address: { type: 'string' },
      vatNumber: nullableString,
    },
  },
  stay: {
    type: 'object',
    required: ['checkIn', 'checkOut', 'guests'],
    properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' }, guests: { type: 'number' } },
  },
  lines: {
    type: 'array',
    items: {
      type: 'object',
      required: ['label', 'amount'],
      properties: { label: { type: 'string' }, amount: { type: 'number' } },
    },
  },
  total: { type: 'number' },
  currency: { type: 'string' },
} as const;

const documentRequired = [
  'id',
  'kind',
  'status',
  'number',
  'issuedAt',
  'requestedAt',
  'bookingId',
  'creditedNumber',
  'replacesNumber',
  'replacedByNumber',
  'seller',
  'billedTo',
  'stay',
  'lines',
  'total',
  'currency',
] as const;

const document = { type: 'object', required: documentRequired, properties: documentProperties } as const;

/** Whom the traveller addresses the invoice to; whether each value is allowed is the domain's to say. */
export const RequestInvoiceBodySchema = {
  type: 'object',
  required: ['billedTo'],
  properties: {
    billedTo: {
      type: 'object',
      required: ['kind', 'name', 'address'],
      properties: {
        kind: { type: 'string' },
        name: { type: 'string' },
        address: { type: 'string' },
        vatNumber: nullableString,
      },
    },
  },
} as const;

export const RequestInvoiceResSchema = accepted;

/** Whom the traveller now addresses the invoice to; the same shape as when they asked for it. */
export const CorrectInvoiceBodySchema = RequestInvoiceBodySchema;

export const CorrectInvoiceResSchema = accepted;

/** A stay's invoice as it stands, with its credit notes, oldest first, and the invoices it replaced, the most recent first. */
export const GetInvoiceResSchema = {
  200: {
    type: 'object',
    required: [...documentRequired, 'creditNotes', 'replaced'],
    properties: {
      ...documentProperties,
      creditNotes: { type: 'array', items: document },
      replaced: { type: 'array', items: document },
    },
  },
  401: refusal,
  404: refusal,
} as const;

/** The invoices and credit notes issued in the host's name, the most recent first. */
export const GetIssuedInvoicesResSchema = {
  200: { type: 'array', items: document },
  401: refusal,
  403: refusal,
} as const;

/** The details a host's invoices are issued under; the values are the domain's to refuse. */
export const DeclareInvoicingDetailsBodySchema = {
  type: 'object',
  required: ['name', 'address'],
  properties: {
    name: { type: 'string' },
    address: { type: 'string' },
    registrationNumber: nullableString,
    vatNumber: nullableString,
    vatMention: nullableString,
  },
} as const;

export const DeclareInvoicingDetailsResSchema = accepted;

export const GetInvoicingDetailsResSchema = {
  200: {
    type: 'object',
    required: ['declared', ...seller.required],
    properties: { declared: { type: 'boolean' }, ...seller.properties },
  },
  401: refusal,
  403: refusal,
} as const;
