import { IResult } from '@Architecture/Domain';

import { HostChannels } from '@Contexts/Booking/Domain/HostChannels/HostChannels';

/** What hosts say of their channels, as aggregates: one per host, loaded and saved whole (the outside-stays storm). */
export interface IHostChannelsRepository {
  /** The host's, or null while they said nothing of any channel. */
  findByHost(hostId: string): Promise<HostChannels | null>;
  save(channels: HostChannels): Promise<IResult<undefined>>;
}
