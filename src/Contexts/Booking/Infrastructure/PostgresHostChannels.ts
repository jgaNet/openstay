import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostChannels } from '@Contexts/Booking/Domain/HostChannels/HostChannels';
import { IHostChannelsRepository } from '@Contexts/Booking/Domain/HostChannels/Ports/IHostChannelsRepository';

/** One row a host who said something of their channels, and one row a channel they said it of (the outside-stays storm). */
export const HOST_CHANNELS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS host_channels (
    host_id TEXT NOT NULL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_channel_tourist_taxes (
    host_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    collects BOOLEAN NOT NULL,
    PRIMARY KEY (host_id, channel)
  );
`;

/** What hosts say of their channels, in Booking's schema. A host's row read at version n is stored at n + 1 only if it is still at n. */
export class PostgresHostChannels implements IHostChannelsRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('booking', HOST_CHANNELS_SCHEMA);
  }

  async findByHost(hostId: string): Promise<HostChannels | null> {
    const row = await this.database.get<{ id: string; host_id: string; version: number }>(
      'SELECT id, host_id, version FROM host_channels WHERE host_id = ?',
      hostId,
    );
    if (!row) return null;
    const taxes = await this.database.all<{ channel: string; collects: boolean }>(
      'SELECT channel, collects FROM host_channel_tourist_taxes WHERE host_id = ?',
      hostId,
    );
    return HostChannels.fromSnapshot({
      id: row.id,
      hostId: row.host_id,
      collectsTouristTax: Object.fromEntries(taxes.map(each => [each.channel, each.collects])),
      version: row.version,
    });
  }

  async save(channels: HostChannels): Promise<IResult<undefined>> {
    const s = channels.toSnapshot();
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Booking', "The host's channels changed since they were read", {
          hostId: s.hostId,
        }),
      );

    if (channels.version === 0) {
      try {
        await this.database.run('INSERT INTO host_channels (host_id, id, version) VALUES (?, ?, 1)', s.hostId, s.id);
      } catch (error) {
        // Two first settings of one host race on its one row (PostgreSQL error 23505): the second is re-decided on the first's.
        if ((error as { code?: string }).code === '23505') return conflict();
        throw error;
      }
    } else {
      const changes = await this.database.run(
        'UPDATE host_channels SET version = ? WHERE host_id = ? AND version = ?',
        channels.version + 1,
        s.hostId,
        channels.version,
      );
      if (changes === 0) return conflict();
    }

    await this.database.run('DELETE FROM host_channel_tourist_taxes WHERE host_id = ?', s.hostId);
    for (const [channel, collects] of Object.entries(s.collectsTouristTax)) {
      await this.database.run(
        'INSERT INTO host_channel_tourist_taxes (host_id, channel, collects) VALUES (?, ?, ?)',
        s.hostId,
        channel,
        collects,
      );
    }
    return Result.ok();
  }
}
