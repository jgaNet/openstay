import { deserialize, serialize } from 'node:v8';

import { CommandStore, ExecutionContextOptions, StoredCommand } from '@Architecture/Application';
import { CommandEvent } from '@Architecture/Domain';

import { PostgresDatabase } from './PostgresDatabase';

/**
 * The commands asked for and not yet decided, in the database (ADR 219). A command is written, claimed by its process for
 * `COMMAND_CLAIM_SECONDS`, before anything runs it, and deleted once its handler has decided it. `lapsed()` takes the commands
 * whose claim has passed — their process stopped, or is past its time — with `FOR UPDATE SKIP LOCKED`, so that two processes
 * recovering at once never take the same one nor wait for each other, and claims them for this process.
 *
 * The payload is kept as V8 serializes it, so that a command carrying bytes (a photo, a proof) or a date comes back as it went in.
 * Every statement runs on the database's connection of its own (`autonomous()`), committed at once: a command is stored before
 * the transport answers, whatever transaction the process has open, and a crash after it leaves it stored.
 */
export const COMMAND_CLAIM_SECONDS = 300;

/** The most commands one recovery takes: the rest wait for the next one, of this process or another. */
const RECOVERY_BATCH = 50;

export class PostgresCommandStore implements CommandStore {
  constructor(private readonly database: PostgresDatabase) {}

  async store(command: StoredCommand): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO commands (id, name, payload, trace_id, auth, claimed_by, claimed_until)
       VALUES (?, ?, ?, ?, ?, ?, now() + make_interval(secs => ?))`,
      command.id,
      command.event.name,
      serialize(command.event.payload ?? null),
      command.traceId,
      JSON.stringify(command.auth),
      this.database.instance,
      COMMAND_CLAIM_SECONDS,
    );
  }

  async lapsed(): Promise<StoredCommand[]> {
    const rows = await this.database.autonomous<{
      seq: string;
      id: string;
      name: string;
      payload: Buffer;
      trace_id: string;
      auth: string;
    }>(
      `UPDATE commands SET claimed_by = ?, claimed_until = now() + make_interval(secs => ?)
       WHERE seq IN (
         SELECT seq FROM commands WHERE claimed_until < now() ORDER BY seq LIMIT ? FOR UPDATE SKIP LOCKED
       )
       RETURNING seq, id, name, payload, trace_id, auth`,
      this.database.instance,
      COMMAND_CLAIM_SECONDS,
      RECOVERY_BATCH,
    );
    return rows
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map(row => ({
        id: row.id,
        // Rebuilt as a command, so that what reads its kind (the Tracker's completion notice) reads it as one.
        event: new CommandEvent({ name: row.name, payload: deserialize(row.payload) }),
        traceId: row.trace_id,
        auth: JSON.parse(row.auth) as ExecutionContextOptions['auth'],
      }));
  }

  async done(id: string): Promise<void> {
    await this.database.autonomous('DELETE FROM commands WHERE id = ?', id);
  }

  async release(): Promise<number> {
    const rows = await this.database.autonomous<{ id: string }>(
      `UPDATE commands SET claimed_until = now() - interval '1 second' WHERE claimed_by = ? AND claimed_until >= now() RETURNING id`,
      this.database.instance,
    );
    return rows.length;
  }
}
