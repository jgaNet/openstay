import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

/** The approvals as read models, for the person's page and the assistant's reads. Never an aggregate. `at` is Port Ouvert's now, which says whether one expired. */
export interface IApprovalQueries {
  /** The approvals asked of an account, the most recently requested first. */
  findViewsOf(accountId: string, at: Date): Promise<ApprovalView[]>;
  /** One approval of the account's, by its id; null when there is none of that id, or when it is another account's (ADR 119). */
  findViewOf(approvalId: string, accountId: string, at: Date): Promise<ApprovalView | null>;
}
