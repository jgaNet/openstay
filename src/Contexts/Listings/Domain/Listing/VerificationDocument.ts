import { VerificationDocumentKindName } from './VerificationDocumentKind';
import { VerificationDocumentType } from './VerificationDocumentFile';

/**
 * A document a host sent for a listing's verification, as the listing keeps it (feature 106): what it is, not its bytes. The bytes are
 * kept apart under `id`, written with the fact and deleted at the decision; `sentAt` is an ISO 8601 instant.
 */
export interface VerificationDocument {
  id: string;
  kind: VerificationDocumentKindName;
  name: string;
  type: VerificationDocumentType;
  size: number;
  sentAt: string;
}
