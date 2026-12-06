import { IResult } from '@Architecture/Domain';

import { SettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposal';

/**
 * The proposals of settings as aggregates (ADR 124). It answers the facts the rules need about the collection: the proposal of a
 * wording's key, and every decided proposal, which the list of settings is made of.
 */
export interface ISettingProposalRepository {
  findById(id: string): Promise<SettingProposal | null>;
  findByKey(key: string): Promise<SettingProposal | null>;
  /** Every proposal an administrator decided, in the order they were opened. */
  findDecided(): Promise<SettingProposal[]>;
  save(proposal: SettingProposal): Promise<IResult<undefined>>;
}
