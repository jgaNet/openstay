import { SettingProposalView } from '@Contexts/Listings/Domain/SettingProposal/SettingProposalReadModels';

/** The read side of the proposed settings (ADR 124). */
export interface ISettingProposalQueries {
  /** The proposals waiting for an administrator, oldest first. */
  waiting(): Promise<SettingProposalView[]>;
}
