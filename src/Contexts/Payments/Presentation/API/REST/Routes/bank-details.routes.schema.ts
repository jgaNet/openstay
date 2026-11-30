/** A host sets the IBAN and the holder they are paid on directly. Which values are allowed is the domain's (ADR 72). */
export const SetBankDetailsBodySchema = {
  type: 'object',
  required: ['iban', 'holder'],
  properties: {
    iban: { type: 'string' },
    holder: { type: 'string' },
  },
} as const;

export const SetBankDetailsResSchema = {
  202: {
    description: 'Accepted: the details are the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/**
 * The details a host is paid on; `changedAt` is when the IBAN took its current value. `directTransferOffered` says whether the host's
 * travellers are offered the direct transfer (at least one of the host's listings is verified), and `directTransferReason` why not.
 */
export const GetBankDetailsResSchema = {
  200: {
    type: 'object',
    required: ['iban', 'holder', 'changedAt', 'directTransferOffered', 'directTransferReason'],
    properties: {
      iban: { type: 'string' },
      holder: { type: 'string' },
      changedAt: { type: 'string' },
      directTransferOffered: { type: 'boolean' },
      directTransferReason: { type: ['string', 'null'], enum: ['no-verified-listing', null] },
    },
  },
} as const;

/** Where the traveller transfers, and the reference to put on the transfer. */
export const GetPaymentInstructionsResSchema = {
  200: {
    type: 'object',
    required: ['iban', 'holder', 'reference', 'changedRecently'],
    properties: {
      iban: { type: 'string' },
      holder: { type: 'string' },
      reference: { type: 'string' },
      changedRecently: { type: 'boolean' },
    },
  },
} as const;
