import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';
import {
  TeamConversationSummaryView,
  TeamConversationView,
} from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationReadModels';

import { TeamConversationRow, TeamMessageRow } from './PostgresTeamConversations';

/**
 * The messages of one side unread by the other: those the other side wrote after the last message this side marked read (all of them
 * when it marked none). `side` is the reader: the account counts the team's messages, the team the account's.
 */
const UNREAD = (reader: 'account' | 'team') => `
  (SELECT COUNT(*) FROM team_messages m
   WHERE m.conversation_id = c.id AND m.from_team = ${reader === 'account' ? 1 : 0}
     AND m.seq > COALESCE((SELECT r.seq FROM team_messages r WHERE r.id = c.${reader}_read_through), 0))`;

/** The team conversations as read models, from the tables they are written to (ADR 133). Stateless over the database. */
export class PostgresTeamConversationQueries implements ITeamConversationQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByAccount(accountId: string): Promise<TeamConversationView | null> {
    const row = await this.database.get<TeamConversationRow & { unread: string | number }>(
      `SELECT c.*, ${UNREAD('account')} AS unread FROM team_conversations c WHERE c.account_id = ?`,
      accountId,
    );
    return row ? this.#view(row) : null;
  }

  async findForTeam(id: string): Promise<TeamConversationView | null> {
    const row = await this.database.get<TeamConversationRow & { unread: string | number }>(
      `SELECT c.*, ${UNREAD('team')} AS unread FROM team_conversations c WHERE c.id = ?`,
      id,
    );
    return row ? this.#view(row) : null;
  }

  async listForTeam(): Promise<TeamConversationSummaryView[]> {
    const rows = await this.database.all<
      TeamConversationRow & { unread: string | number; text: string; from_team: number; sent_at: string }
    >(
      `SELECT c.*, ${UNREAD('team')} AS unread, last.text, last.from_team, last.sent_at
       FROM team_conversations c
       JOIN LATERAL (SELECT text, from_team, sent_at FROM team_messages m WHERE m.conversation_id = c.id ORDER BY seq DESC LIMIT 1) last ON TRUE
       ORDER BY c.last_message_at DESC, c.id`,
    );
    return rows.map(row => ({
      id: row.id,
      accountId: row.account_id,
      lastMessage: { text: row.text, fromTeam: Number(row.from_team) === 1, sentAt: row.sent_at },
      unread: Number(row.unread),
    }));
  }

  async #view(row: TeamConversationRow & { unread: string | number }): Promise<TeamConversationView> {
    const messages = await this.database.all<TeamMessageRow>(
      'SELECT id, sender_id, from_team, text, sent_at FROM team_messages WHERE conversation_id = ? ORDER BY seq',
      row.id,
    );
    return {
      id: row.id,
      accountId: row.account_id,
      messages: messages.map(each => ({
        id: each.id,
        fromTeam: Number(each.from_team) === 1,
        senderId: each.sender_id,
        text: each.text,
        sentAt: each.sent_at,
      })),
      unread: Number(row.unread),
    };
  }
}
