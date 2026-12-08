import {
  TeamConversationSummaryView,
  TeamConversationView,
} from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationReadModels';

/** The team conversations as read (ADR 133): an account's own, one by id, and the administrators' list, the latest message first. */
export interface ITeamConversationQueries {
  /** The account's conversation with the team, with the team's messages it has not read; null when there is none yet. */
  findByAccount(accountId: string): Promise<TeamConversationView | null>;
  /** One conversation as the team reads it, with the account's messages no administrator has read; null when there is none. */
  findForTeam(id: string): Promise<TeamConversationView | null>;
  /** Every team conversation, the latest message first, with the account's messages no administrator has read. */
  listForTeam(): Promise<TeamConversationSummaryView[]>;
}
