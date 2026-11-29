import { IResult } from '@Architecture/Domain';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';

/** The approvals as aggregates: loaded and saved whole. */
export interface IApprovals {
  findById(id: string): Promise<Approval | null>;
  save(approval: Approval): Promise<IResult<undefined>>;
}
