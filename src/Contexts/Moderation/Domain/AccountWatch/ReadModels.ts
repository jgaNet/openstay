import { FlagKind } from './DTOs';

/** A flag as an administrator reads it. */
export interface FlagReadModel {
  id: string;
  accountId: string;
  kind: FlagKind;
  at: string;
}
