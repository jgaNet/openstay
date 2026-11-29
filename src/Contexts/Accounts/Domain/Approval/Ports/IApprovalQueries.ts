import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

/** The approvals as read models, for the person's page. Never an aggregate. `at` is OpenStay's now, which says whether one expired. */
export interface IApprovalQueries {
  /** The approvals asked of an account, the most recently requested first. */
  findViewsOf(accountId: string, at: Date): Promise<ApprovalView[]>;
}
