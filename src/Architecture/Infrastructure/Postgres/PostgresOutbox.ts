import { v4 as uuidv4 } from 'uuid';

import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';

import { PostgresDatabase } from './PostgresDatabase';

/**
 * The outbox in the database (ADR 24): a fact is stored with the writes it describes, and is
 * published from there after the commit, so a crash between the two delays it rather than losing it.
 *
 * An entry is `staged` while its transaction is open and becomes `pending` in that transaction's
 * commit (`seal()`, called by the unit of work). Only `pending` entries are relayed, so a fact of
 * a transaction still open, or one that rolls back, is never published: the relay reads the same
 * connection, and that connection may be inside a transaction of this process.
 *
 * What comes back from `pending()` after a restart is the name and the payload of the event, not
 * its class: the bus routes on the name, so a subscriber receives the same message.
 *
 * Several processes share the outbox (ADR 184): `pending()` claims the entries it answers, for
 * `CLAIM_SECONDS`, in the name of its process (`PostgresDatabase.instance`), taking the rows with
 * `FOR UPDATE SKIP LOCKED` so that two processes claiming at once never claim the same entry nor
 * wait for each other. It answers the entries no process claims, those whose claim has lapsed (its
 * process stopped, or is slow), and those its own process claims, which it relays one at a time.
 * The claim, its release and the acknowledgement run on the database's connection of its own
 * (`autonomous()`), committed at once: on the shared connection they could join a transaction of
 * this process and be rolled back with it. That connection sees committed rows only, so it never
 * sees an entry still staged.
 */
/** How long a process answers for the entries it claimed: past it, another process may deliver them. */
export const CLAIM_SECONDS = 300;

/** The most entries one relay claims: the rest wait for the next relay, of this process or another. */
const CLAIM_BATCH = 100;

export class PostgresOutbox implements Outbox {
  constructor(private readonly database: PostgresDatabase) {}

  async append(events: Event<unknown>[]): Promise<OutboxEntry[]> {
    // Outside a transaction there is no commit to seal it: it is pending at once.
    const status = this.database.inTransaction ? 'staged' : 'pending';
    const entries: OutboxEntry[] = [];
    for (const event of events) {
      const entry = { id: uuidv4(), event };
      await this.database.run(
        'INSERT INTO outbox (id, status, name, payload) VALUES (?, ?, ?, ?)',
        entry.id,
        status,
        event.name,
        JSON.stringify(event.payload ?? null),
      );
      entries.push(entry);
    }
    return entries;
  }

  async pending(): Promise<OutboxEntry[]> {
    const rows = await this.database.autonomous<{ seq: number; id: string; name: string; payload: string }>(
      `UPDATE outbox SET claimed_by = ?, claimed_until = now() + make_interval(secs => ?)
       WHERE seq IN (
         SELECT seq FROM outbox
         WHERE status = 'pending' AND (claimed_until IS NULL OR claimed_until < now() OR claimed_by = ?)
         ORDER BY seq LIMIT ? FOR UPDATE SKIP LOCKED
       )
       RETURNING seq, id, name, payload`,
      this.database.instance,
      CLAIM_SECONDS,
      this.database.instance,
      CLAIM_BATCH,
    );
    return rows
      .sort((a, b) => a.seq - b.seq)
      .map(row => ({
        id: row.id,
        event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
      }));
  }

  async markPublished(id: string): Promise<void> {
    await this.database.autonomous('DELETE FROM outbox WHERE id = ?', id);
  }

  async release(id: string): Promise<void> {
    await this.database.autonomous(
      'UPDATE outbox SET claimed_by = NULL, claimed_until = NULL WHERE id = ? AND claimed_by = ?',
      id,
      this.database.instance,
    );
  }

  /** The unit of work's commit: this transaction's staged entries become pending, with its writes. */
  async seal(): Promise<void> {
    await this.database.run("UPDATE outbox SET status = 'pending' WHERE status = 'staged'");
  }
}
