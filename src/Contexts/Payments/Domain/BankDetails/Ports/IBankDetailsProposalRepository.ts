import { IResult } from '@Architecture/Domain';

import { BankDetailsProposal } from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposal';

export interface IBankDetailsProposalRepository {
  findById(id: string): Promise<BankDetailsProposal | null>;
  save(proposal: BankDetailsProposal): Promise<IResult<undefined>>;
}
