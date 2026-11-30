import { BankDetailsProposalRecord } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';

export interface IBankDetailsProposalQueries {
  /** The proposal as stored, or null when there is none by that id. */
  findRecord(id: string): Promise<BankDetailsProposalRecord | null>;
}
