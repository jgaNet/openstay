import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { TeamConversation } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';
import { ITeamConversationRepository } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationRepository';

/**
 * The team conversations and the broadcasts in the `messaging` schema (ADR 133). An account has one conversation with the team: the
 * unique key on the account is what makes two first messages written at once one conversation. `seq` is the order the messages
 * were written in; a message is never changed. A broadcast is written once.
 */
export const TEAM_MESSAGING_SCHEMA = `
  CREATE TABLE IF NOT EXISTS team_conversations (
    id TEXT NOT NULL PRIMARY KEY,
    account_id TEXT NOT NULL UNIQUE,
    last_message_at TEXT NOT NULL,
    account_read_through TEXT,
    team_read_through TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS team_conversations_by_last_message ON team_conversations (last_message_at DESC);
  CREATE TABLE IF NOT EXISTS team_messages (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    from_team INTEGER NOT NULL,
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS team_messages_by_conversation ON team_messages (conversation_id, seq);
  CREATE TABLE IF NOT EXISTS team_broadcasts (
    id TEXT NOT NULL PRIMARY KEY,
    admin_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    account_ids_json TEXT NOT NULL,
    recipients_json TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );
`;

export type TeamConversationRow = {
  id: string;
  account_id: string;
  last_message_at: string;
  account_read_through: string | null;
  team_read_through: string | null;
  version: number;
};

export type TeamMessageRow = { id: string; sender_id: string; from_team: number; text: string; sent_at: string };

/**
 * The team conversations, read and saved as aggregates. The version is the optimistic-concurrency check: a conversation read at version
 * n is stored at n + 1 only if its row is still at n; a first save that meets the row another writer made for the same account is a
 * conflict too, and the handler runs again on that conversation.
 */
export class PostgresTeamConversations implements ITeamConversationRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('messaging', TEAM_MESSAGING_SCHEMA);
  }

  async findById(id: string): Promise<TeamConversation | null> {
    return this.#load(
      await this.database.get<TeamConversationRow>('SELECT * FROM team_conversations WHERE id = ?', id),
    );
  }

  async findByAccount(accountId: string): Promise<TeamConversation | null> {
    return this.#load(
      await this.database.get<TeamConversationRow>('SELECT * FROM team_conversations WHERE account_id = ?', accountId),
    );
  }

  async save(conversation: TeamConversation): Promise<IResult<undefined>> {
    const s = conversation.toSnapshot();
    const lastMessageAt = s.messages.reduce((latest, each) => (each.sentAt > latest ? each.sentAt : latest), '');

    if (conversation.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO team_conversations (id, account_id, last_message_at, account_read_through, team_read_through, version) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        s.id,
        s.accountId,
        lastMessageAt,
        s.accountReadThrough,
        s.teamReadThrough,
        1,
      );
      if (inserted === 0) return conflict(s.accountId);
    } else {
      const changes = await this.database.run(
        'UPDATE team_conversations SET last_message_at = ?, account_read_through = ?, team_read_through = ?, version = ? WHERE id = ? AND version = ?',
        lastMessageAt,
        s.accountReadThrough,
        s.teamReadThrough,
        conversation.version + 1,
        s.id,
        conversation.version,
      );
      if (changes === 0) return conflict(s.accountId);
    }

    // The messages already stored stay as they are; the ones after them are written, in the order they were sent.
    const stored = await this.database.get<{ count: string | number }>(
      'SELECT COUNT(*) AS count FROM team_messages WHERE conversation_id = ?',
      s.id,
    );
    for (const each of s.messages.slice(Number(stored?.count ?? 0))) {
      await this.database.run(
        'INSERT INTO team_messages (id, conversation_id, sender_id, from_team, text, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
        each.id,
        s.id,
        each.senderId,
        each.fromTeam ? 1 : 0,
        each.text,
        each.sentAt,
      );
    }
    return Result.ok();
  }

  async #load(row: TeamConversationRow | undefined): Promise<TeamConversation | null> {
    if (!row) return null;
    const messages = await this.database.all<TeamMessageRow>(
      'SELECT id, sender_id, from_team, text, sent_at FROM team_messages WHERE conversation_id = ? ORDER BY seq',
      row.id,
    );
    return TeamConversation.fromSnapshot({
      id: row.id,
      accountId: row.account_id,
      messages: messages.map(each => ({
        id: each.id,
        senderId: each.sender_id,
        fromTeam: Number(each.from_team) === 1,
        text: each.text,
        sentAt: each.sent_at,
      })),
      accountReadThrough: row.account_read_through,
      teamReadThrough: row.team_read_through,
      version: Number(row.version),
    });
  }
}

function conflict(accountId: string): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Messaging', 'The conversation with the team was changed meanwhile', {
      accountId,
    }),
  );
}
