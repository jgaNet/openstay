import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { dayOf } from '@SharedKernel/Application/Clock';

import { AccountWatch } from '@Contexts/Moderation/Domain/AccountWatch/AccountWatch';
import {
  CancellationSnapshot,
  FirstMessageSnapshot,
  FlagKind,
  FlagSnapshot,
} from '@Contexts/Moderation/Domain/AccountWatch/DTOs';
import { IAccountWatchRepository } from '@Contexts/Moderation/Domain/AccountWatch/Ports/IAccountWatchRepository';

import { MODERATION_MIGRATIONS, MODERATION_SCHEMA } from './ModerationSchema';

type WatchRow = {
  id: string;
  account_id: string;
  cancellations: string;
  first_messages: string;
  version: number;
};
type FlagRow = { id: string; kind: FlagKind; at: string };

/**
 * The account watches in the database, read as the aggregates they make and saved at the version they were read at (ADR 71). A watch
 * is one row per account, unique, holding what can still count as JSON; a flag one row per flag, inserted once with its watch.
 */
export class PostgresAccountWatches implements IAccountWatchRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', MODERATION_SCHEMA);
    for (const [id, sql] of MODERATION_MIGRATIONS) database.migration(id, 'moderation', sql);
  }

  /**
   * Within a transaction, an account's watch read is the reader's until the commit (ADR 217): the facts it notes arrive at once
   * from many reactions on many servers (eight first messages sent together), and each must be noted on what the one before
   * wrote, never lost to conflicts that outnumber the reaction's three attempts.
   */
  async findByAccount(accountId: string): Promise<AccountWatch | null> {
    await this.database.lock(`account-watch:${accountId}`);
    const row = await this.database.get<WatchRow>(
      'SELECT * FROM moderation_account_watches WHERE account_id = ?',
      accountId,
    );
    if (!row) return null;
    const flags = await this.database.all<FlagRow>(
      'SELECT id, kind, at FROM moderation_account_flags WHERE watch_id = ? ORDER BY seq',
      row.id,
    );
    return AccountWatch.fromSnapshot({
      id: row.id,
      version: row.version,
      accountId: row.account_id,
      cancellations: JSON.parse(row.cancellations) as CancellationSnapshot[],
      firstMessages: JSON.parse(row.first_messages) as FirstMessageSnapshot[],
      flags: flags.map((each): FlagSnapshot => ({ id: each.id, kind: each.kind, at: each.at })),
    });
  }

  async save(watch: AccountWatch): Promise<IResult<undefined>> {
    const s = watch.toSnapshot();
    const cancellations = JSON.stringify(s.cancellations);
    const firstMessages = JSON.stringify(s.firstMessages);
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO moderation_account_watches (id, account_id, cancellations, first_messages, version)
               VALUES (?, ?, ?, ?, 1) ON CONFLICT (account_id) DO NOTHING`,
              s.id,
              s.accountId,
              cancellations,
              firstMessages,
            )
          : await this.database.run(
              `UPDATE moderation_account_watches SET cancellations = ?, first_messages = ?, version = ?
               WHERE id = ? AND version = ?`,
              cancellations,
              firstMessages,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Moderation', 'The account watch changed since it was read', {
            accountId: s.accountId,
          }),
        );
      }
      for (const flag of s.flags) {
        await this.database.run(
          `INSERT INTO moderation_account_flags (id, watch_id, account_id, kind, day, at)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          flag.id,
          s.id,
          s.accountId,
          flag.kind,
          dayOf(new Date(flag.at)),
          flag.at,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
