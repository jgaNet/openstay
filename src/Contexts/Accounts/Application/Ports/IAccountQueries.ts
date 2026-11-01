import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';

/** What a screen reads of accounts. Read models only: never an aggregate. */
export interface IAccountQueries {
  /** The account with this id, or undefined when there is none. */
  findView(id: string): Promise<AccountView | undefined>;
}
