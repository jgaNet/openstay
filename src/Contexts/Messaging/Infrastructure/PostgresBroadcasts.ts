import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Broadcast } from '@Contexts/Messaging/Domain/Broadcast/Broadcast';
import { IBroadcastRepository } from '@Contexts/Messaging/Domain/Broadcast/Ports/IBroadcastRepository';

import { TEAM_MESSAGING_SCHEMA } from './PostgresTeamConversations';

type BroadcastRow = {
  id: string;
  admin_id: string;
  kind: string;
  account_ids_json: string;
  recipients_json: string;
  text: string;
  sent_at: string;
};

/** The broadcasts (ADR 132): each written once, with its id, and never changed. */
export class PostgresBroadcasts implements IBroadcastRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('messaging', TEAM_MESSAGING_SCHEMA);
  }

  async findById(id: string): Promise<Broadcast | null> {
    const row = await this.database.get<BroadcastRow>('SELECT * FROM team_broadcasts WHERE id = ?', id);
    if (!row) return null;
    return Broadcast.fromSnapshot({
      id: row.id,
      adminId: row.admin_id,
      kind: row.kind,
      accountIds: JSON.parse(row.account_ids_json) as string[],
      recipients: JSON.parse(row.recipients_json) as string[],
      text: row.text,
      sentAt: row.sent_at,
      version: 1,
    });
  }

  async save(broadcast: Broadcast): Promise<IResult<undefined>> {
    const s = broadcast.toSnapshot();
    await this.database.run(
      'INSERT INTO team_broadcasts (id, admin_id, kind, account_ids_json, recipients_json, text, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
      s.id,
      s.adminId,
      s.kind,
      JSON.stringify(s.accountIds),
      JSON.stringify(s.recipients),
      s.text,
      s.sentAt,
    );
    return Result.ok();
  }
}
