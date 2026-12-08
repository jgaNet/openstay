import { IResult } from '@Architecture/Domain';

import { TeamConversation } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';

/** The team conversations, loaded and saved as aggregates (ADR 133): one per account. */
export interface ITeamConversationRepository {
  findById(id: string): Promise<TeamConversation | null>;
  findByAccount(accountId: string): Promise<TeamConversation | null>;
  /** Stores version + 1; refuses a conversation no longer at the version it was read at, or a second one for the same account. */
  save(conversation: TeamConversation): Promise<IResult<undefined>>;
}
