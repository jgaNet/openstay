import { FlagReadModel } from '@Contexts/Moderation/Domain/AccountWatch/ReadModels';

/** What the administrators read of the flags. */
export interface IFlagQueries {
  /** Every flag of every account, the newest first (by `at`, then the latest raised); none is an empty list. */
  listAll(): Promise<FlagReadModel[]>;
}
