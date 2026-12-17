/** A host sets the IBAN and the holder they are paid on directly. Which values are allowed is the domain's (ADR 72). */
/** Setting the details takes the account's current password beside them (ADR 156): a session alone does not move the money. */
export const SetBankDetailsBodySchema = {
  type: 'object',
  required: ['iban', 'holder', 'password'],
  properties: {
    iban: { type: 'string' },
    holder: { type: 'string' },
    password: { type: 'string', description: "The account's current password" },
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

/** A host proposes the IBAN and the holder, to be set once the person approved the proposal (ADR 100). The shape only. */
/** A proposal sets nothing yet, so it takes no password: the approval of the person, or the password at applying, is the proof. */
export const ProposeBankDetailsBodySchema = {
  type: 'object',
  required: ['iban', 'holder'],
  properties: {
    iban: { type: 'string' },
    holder: { type: 'string' },
  },
} as const;

export const ProposeBankDetailsResSchema = {
  202: {
    description: 'Accepted: the proposal id is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/**
 * Applying a proposal is accepted at once; the details are the operation result. The body carries the account's current password
 * (ADR 156), or, from a channel that requires the person's approval, the approval (ADR 100).
 */
export const ApplyBankDetailsProposalResSchema = {
  202: {
    description: 'Accepted: the details are the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** A proposal as the host reads it: the IBAN and the holder in clear, the current details beside, where it stands, and the digest an approval binds to. */
export const GetBankDetailsProposalResSchema = {
  200: {
    type: 'object',
    required: ['id', 'iban', 'holder', 'current', 'proposedAt', 'expiresAt', 'status', 'digest'],
    properties: {
      id: { type: 'string' },
      iban: { type: 'string' },
      holder: { type: 'string' },
      current: {
        type: ['object', 'null'],
        required: ['iban', 'holder', 'changedAt'],
        properties: { iban: { type: 'string' }, holder: { type: 'string' }, changedAt: { type: 'string' } },
        description: 'The details the host is paid on now, or null while they have none',
      },
      proposedAt: { type: 'string' },
      expiresAt: { type: 'string' },
      status: { type: 'string', enum: ['proposed', 'applied', 'expired'] },
      digest: {
        type: 'string',
        description:
          'What binds an approval of this proposal: a SHA-256 of the proposal, the host, the IBAN and the holder',
      },
    },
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
